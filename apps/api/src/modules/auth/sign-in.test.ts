import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { movingClock } from '../../test/moving-clock.js';
import { markSet } from '../../test/signed-in-mark.js';
import { testDependencies, testTrustedOrigin } from '../../test/test-dependencies.js';
import type { CodeDelivery, SignInCodes, SignInOutcome } from './sign-in.js';

const errorOf = (response: request.Response) =>
  (response.body as { error: { code: string; attemptsLeft?: number; details: unknown[] } }).error;

function fakeCodes(delivery: CodeDelivery = 'sent', outcome?: SignInOutcome) {
  const sent: string[] = [];
  const tried: { email: string; code: string; name?: string; connectionRequest?: string }[] = [];
  const codes: SignInCodes = {
    send: (email) => {
      sent.push(email);
      return Promise.resolve(delivery);
    },
    signIn: (email, code, name, connectionRequest) => {
      tried.push({
        email,
        code,
        ...(name !== undefined && { name }),
        ...(connectionRequest !== undefined && { connectionRequest }),
      });
      return Promise.resolve(
        outcome ?? { status: 'signed-in', cookies: ['qando.session_token=abc; Path=/; HttpOnly'] },
      );
    },
  };
  return { codes, sent, tried };
}

function appWith(codes: SignInCodes, now?: () => Date) {
  return createApp({ ...testDependencies(), signInCodes: codes, ...(now && { now }) });
}

const sendCode = (app: ReturnType<typeof appWith>, email = 'ana@example.com', ip = '1.1.1.1') =>
  request(app)
    .post('/api/auth/sign-in-code')
    .set('Origin', testTrustedOrigin)
    .set('X-Forwarded-For', ip)
    .send({ email });

const signIn = (
  app: ReturnType<typeof appWith>,
  body: object = { email: 'ana@example.com', code: '482915' },
  ip = '1.1.1.1',
) =>
  request(app)
    .post('/api/auth/sign-in')
    .set('Origin', testTrustedOrigin)
    .set('X-Forwarded-For', ip)
    .send(body);

afterEach(() => {
  vi.useRealTimers();
});

describe('POST /api/auth/sign-in-code', () => {
  it('sends a code to the email, in lower case, and says when a new one may be asked for', async () => {
    const { codes, sent } = fakeCodes();

    const response = await sendCode(appWith(codes), ' Ana@Example.com ');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({ sent: true, resendAfterSeconds: 30 });
    expect(sent).toEqual(['ana@example.com']);
  });

  it('answers 502 CODE_NOT_DELIVERED when the email server did not take it', async () => {
    const { codes } = fakeCodes('not-delivered');

    const response = await sendCode(appWith(codes));

    expect(response.status).toBe(502);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      error: {
        code: 'CODE_NOT_DELIVERED',
        message: 'The code email could not be delivered',
        details: [],
      },
    });
  });

  it('lets a code that was not delivered be asked for again at once', async () => {
    const { codes, sent } = fakeCodes('not-delivered');
    const app = appWith(codes);
    await sendCode(app);

    const again = await sendCode(app);

    expect(again.status).toBe(502);
    expect(sent).toHaveLength(2);
  });

  it('counts a code delivered after the browser gave up waiting', async () => {
    let deliver: (() => void) | undefined;
    const codes: SignInCodes = {
      send: () =>
        deliver
          ? Promise.resolve('sent')
          : new Promise((resolve) => {
              deliver = () => {
                resolve('sent');
              };
            }),
      signIn: () => Promise.reject(new Error('Not tried')),
    };
    const app = appWith(codes);
    await expect(sendCode(app).timeout(50)).rejects.toThrow('Timeout');
    // The server sees the browser leave before the email server answers.
    await new Promise((resolve) => setTimeout(resolve, 50));
    deliver?.();
    await new Promise((resolve) => setTimeout(resolve, 20));

    const again = await sendCode(app);

    expect(again.status).toBe(429);
  });

  it('lets a code be asked for at once after a refused delivery, despite a retry refused meanwhile', async () => {
    let refuse: (() => void) | undefined;
    const codes: SignInCodes = {
      send: () =>
        refuse
          ? Promise.resolve('sent')
          : new Promise((resolve) => {
              refuse = () => {
                resolve('not-delivered');
              };
            }),
      signIn: () => Promise.reject(new Error('Not tried')),
    };
    const app = appWith(codes);
    const first = sendCode(app).then((response) => response.status);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const meanwhile = await sendCode(app);
    refuse?.();

    const failed = await first;
    const retry = await sendCode(app);

    expect(meanwhile.status).toBe(429);
    expect(failed).toBe(502);
    expect(retry.status).toBe(200);
  });

  it('keeps 30 seconds after a code delivered while an older one was still failing', async () => {
    const clock = movingClock();
    let refuse: (() => void) | undefined;
    const codes: SignInCodes = {
      send: () =>
        refuse
          ? Promise.resolve('sent')
          : new Promise((resolve) => {
              refuse = () => {
                resolve('not-delivered');
              };
            }),
      signIn: () => Promise.reject(new Error('Not tried')),
    };
    const app = appWith(codes, clock.now);
    const slow = sendCode(app).then((response) => response.status);
    await vi.waitFor(() => {
      expect(refuse).toBeDefined();
    });
    clock.advance(31_000);
    const delivered = await sendCode(app);
    refuse?.();
    expect(await slow).toBe(502);

    const tooSoon = await sendCode(app);

    expect(delivered.status).toBe(200);
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.headers['retry-after']).toBe('30');
  });

  it('refuses a body that is not an email with 400, sending nothing', async () => {
    const { codes, sent } = fakeCodes();

    const response = await sendCode(appWith(codes), 'ana');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The request breaks the contract',
        details: [{ code: 'INVALID_FIELD', in: 'body', path: ['email'] }],
      },
    });
    expect(sent).toEqual([]);
  });

  it('refuses a request from a page of another site with 403, sending nothing', async () => {
    const { codes, sent } = fakeCodes();

    const response = await request(appWith(codes))
      .post('/api/auth/sign-in-code')
      .set('Origin', 'https://evil.test')
      .send({ email: 'ana@example.com' });

    expect(response.status).toBe(403);
    expect(sent).toEqual([]);
  });

  it('sends a new code for the same email only after 30 seconds', async () => {
    const clock = movingClock();
    const { codes, sent } = fakeCodes();
    const app = appWith(codes, clock.now);
    await sendCode(app, 'Ana@example.com');

    clock.advance(29_000);
    const early = await sendCode(app, 'ana@example.com');
    clock.advance(1_000);
    const later = await sendCode(app, 'ana@example.com');

    expect(early.status).toBe(429);
    expect(early.headers['retry-after']).toBe('1');
    expect(errorOf(early).code).toBe('RATE_LIMITED');
    expect(later.status).toBe(200);
    expect(sent).toHaveLength(2);
  });

  it('sends at most 5 codes an hour to one email, from any address', async () => {
    const clock = movingClock();
    const { codes, sent } = fakeCodes();
    const app = appWith(codes, clock.now);
    for (let send = 0; send < 5; send += 1) {
      expect((await sendCode(app, 'ana@example.com', `2.2.2.${send}`)).status).toBe(200);
      clock.advance(30_000);
    }

    const sixth = await sendCode(app, 'ana@example.com', '2.2.2.9');
    clock.advance(60 * 60_000 - 5 * 30_000);
    const nextHour = await sendCode(app, 'ana@example.com', '2.2.2.9');

    expect(sixth.status).toBe(429);
    expect(sixth.headers['retry-after']).toBe(String(60 * 60 - 5 * 30));
    expect(nextHour.status).toBe(200);
    expect(sent).toHaveLength(6);
  });

  it('limits each email on its own', async () => {
    const { codes } = fakeCodes();
    const app = appWith(codes);
    await sendCode(app, 'ana@example.com');

    const other = await sendCode(app, 'luis@example.com');

    expect(other.status).toBe(200);
  });

  it('answers at most 20 requests an hour from one address, whatever the email', async () => {
    const { codes, sent } = fakeCodes();
    const app = appWith(codes);
    for (let send = 0; send < 20; send += 1) {
      expect((await sendCode(app, `person${send}@example.com`)).status).toBe(200);
    }

    const refused = await sendCode(app, 'one-more@example.com');
    const otherAddress = await sendCode(app, 'one-more@example.com', '3.3.3.3');

    expect(refused.status).toBe(429);
    expect(otherAddress.status).toBe(200);
    expect(sent).toHaveLength(21);
  });
});

describe('POST /api/auth/sign-in', () => {
  it('signs the browser in with the code: the session cookie is set', async () => {
    const { codes, tried } = fakeCodes();

    const response = await signIn(appWith(codes), { email: 'Ana@Example.com', code: '482915' });

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['set-cookie']).toEqual([
      'qando.session_token=abc; Path=/; HttpOnly',
      markSet,
    ]);
    expect(response.body).toEqual({ signedIn: true });
    expect(tried).toEqual([{ email: 'ana@example.com', code: '482915' }]);
  });

  it('marks each sign-in apart, whatever mark the browser has', async () => {
    const app = appWith(fakeCodes().codes);
    const marks: (string | undefined)[] = [];

    for (const code of ['482915', '482916']) {
      const response = await signIn(app, { email: 'ana@example.com', code }).set(
        'Cookie',
        `qando.signed_in=${marks.at(-1) ?? 'dGhlIG1hcmsgb2YgYW5h_-'}`,
      );
      marks.push(/^qando\.signed_in=([^;]+);/.exec(response.get('Set-Cookie')?.at(-1) ?? '')?.[1]);
    }

    expect(marks[0]).toMatch(/^[\w-]{22}$/);
    expect(marks[0]).not.toBe('dGhlIG1hcmsgb2YgYW5h_-');
    expect(marks[1]).toMatch(/^[\w-]{22}$/);
    expect(marks[1]).not.toBe(marks[0]);
  });

  it('tells a wrong code with the attempts left', async () => {
    const { codes } = fakeCodes('sent', { status: 'wrong-code', attemptsLeft: 4 });

    const response = await signIn(appWith(codes));

    expect(response.status).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.body).toEqual({
      error: {
        code: 'WRONG_CODE',
        message: 'The code is not the last one sent to this email',
        details: [],
        attemptsLeft: 4,
      },
    });
  });

  it.each([
    [{ status: 'expired' }, 'CODE_EXPIRED', 'The email has no valid code'],
    [{ status: 'too-many-attempts' }, 'TOO_MANY_ATTEMPTS', 'The code is void after 5 wrong tries'],
  ] as const)('answers %o with 400 %s', async (outcome, code, message) => {
    const { codes } = fakeCodes('sent', outcome);

    const response = await signIn(appWith(codes));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: { code, message, details: [] } });
  });

  it('refuses a code that is not 6 digits with 400, trying nothing', async () => {
    const { codes, tried } = fakeCodes();

    const response = await signIn(appWith(codes), { email: 'ana@example.com', code: '4829' });

    expect(response.status).toBe(400);
    expect(errorOf(response).details).toEqual([
      { code: 'INVALID_FIELD', in: 'body', path: ['code'] },
    ]);
    expect(tried).toEqual([]);
  });

  it('hands over the name of a new account, trimmed', async () => {
    const { codes, tried } = fakeCodes();

    const response = await signIn(appWith(codes), {
      email: 'ana@example.com',
      code: '482915',
      name: ' Ana ',
    });

    expect(response.status).toBe(200);
    expect(tried).toEqual([{ email: 'ana@example.com', code: '482915', name: 'Ana' }]);
  });

  it('takes the longest name its rule allows, whatever its bytes', async () => {
    const { codes, tried } = fakeCodes();
    // 30 characters as people see them, each a family of four with skin tones: 1,283 bytes sent.
    const name = '👩🏽‍👩🏽‍👧🏽‍👦🏽'.repeat(30);

    const response = await signIn(appWith(codes), {
      email: 'ana@example.com',
      code: '482915',
      name,
    });

    expect(response.status).toBe(200);
    expect(tried).toEqual([{ email: 'ana@example.com', code: '482915', name }]);
  });

  it('hands over the request to connect its page was opened with, and answers where the browser goes on', async () => {
    const continueTo = '/api/auth/oauth2/authorize?response_type=code&client_id=c';
    const { codes, tried } = fakeCodes('sent', {
      status: 'signed-in',
      cookies: ['qando.session_token=abc; Path=/; HttpOnly'],
      continueTo,
    });
    const connectionRequest = 'response_type=code&client_id=c&exp=1780000600&sig=a%2Bb%3D';

    const response = await signIn(appWith(codes), {
      email: 'ana@example.com',
      code: '482915',
      connectionRequest,
    });

    expect(response.status).toBe(200);
    expect(response.headers['set-cookie']).toEqual([
      'qando.session_token=abc; Path=/; HttpOnly',
      markSet,
    ]);
    expect(response.body).toEqual({ signedIn: true, continueTo });
    expect(tried).toEqual([{ email: 'ana@example.com', code: '482915', connectionRequest }]);
  });

  it('takes a request to connect as long as an address can carry, with the longest name', async () => {
    const { codes, tried } = fakeCodes();
    const name = '👩🏽‍👩🏽‍👧🏽‍👦🏽'.repeat(30);
    // An address is at most 16 KB, and signing a request adds some hundreds of bytes to it.
    const connectionRequest = `state=${'s'.repeat(17_000)}&sig=s`;

    const response = await signIn(appWith(codes), {
      email: 'ana@example.com',
      code: '482915',
      name,
      connectionRequest,
    });

    expect(response.status).toBe(200);
    expect(tried).toEqual([{ email: 'ana@example.com', code: '482915', name, connectionRequest }]);
  });

  it('reads no body larger than any sign-in, trying nothing', async () => {
    const { codes, tried } = fakeCodes();

    const response = await signIn(appWith(codes), {
      email: 'ana@example.com',
      code: '482915',
      connectionRequest: `state=${'s'.repeat(33_000)}&sig=s`,
    });

    // A request that cannot be read is the client's error, whatever made it so.
    expect(response.status).toBe(400);
    expect(tried).toEqual([]);
  });

  it('refuses an empty request to connect with 400, trying nothing', async () => {
    const { codes, tried } = fakeCodes();

    const response = await signIn(appWith(codes), {
      email: 'ana@example.com',
      code: '482915',
      connectionRequest: '',
    });

    expect(response.status).toBe(400);
    expect(errorOf(response).code).toBe('VALIDATION_FAILED');
    expect(tried).toEqual([]);
  });

  it.each([
    ['too short', ' A '],
    ['too long', 'a'.repeat(31)],
  ])('refuses a name %s with 400, trying nothing', async (_, name) => {
    const { codes, tried } = fakeCodes();

    const response = await signIn(appWith(codes), {
      email: 'ana@example.com',
      code: '482915',
      name,
    });

    expect(response.status).toBe(400);
    expect(errorOf(response).code).toBe('VALIDATION_FAILED');
    expect(errorOf(response).details).toEqual([
      { code: 'INVALID_FIELD', in: 'body', path: ['name'] },
    ]);
    expect(tried).toEqual([]);
  });

  it('refuses a sign-in from a page of another site with 403, trying nothing', async () => {
    const { codes, tried } = fakeCodes();

    const response = await request(appWith(codes))
      .post('/api/auth/sign-in')
      .send({ email: 'ana@example.com', code: '482915' });

    expect(response.status).toBe(403);
    expect(tried).toEqual([]);
  });

  it('answers at most 30 tries in 15 minutes from one address', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { codes, tried } = fakeCodes('sent', { status: 'wrong-code', attemptsLeft: 4 });
    const app = appWith(codes);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      expect((await signIn(app)).status).toBe(400);
    }

    const refused = await signIn(app);
    vi.advanceTimersByTime(15 * 60_000);
    const later = await signIn(app);

    expect(refused.status).toBe(429);
    expect(refused.headers['retry-after']).toBe(String(15 * 60));
    expect(later.status).toBe(400);
    expect(tried).toHaveLength(31);
  });
});
