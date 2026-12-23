import { describe, expect, it } from 'vitest';
import {
  googleEmailNotVouched,
  googleSignInBodySchema,
  googleSignInEndpoint,
  googleSignInFailed,
  googleSignInStartedSchema,
} from './google-sign-in.js';

const asked = { from: '/sign-in?returnTo=%2Fmy-events', returnTo: '/my-events' };

describe('sign-in with Google contract', () => {
  it('takes the page the button is on and the one to go on at', () => {
    expect(googleSignInBodySchema.parse(asked)).toEqual(asked);
  });

  it('takes the request to connect that opened the sign-in page', () => {
    const connecting = { ...asked, connectionRequest: 'client_id=a&sig=b' };

    expect(googleSignInBodySchema.parse(connecting)).toEqual(connecting);
    expect(googleSignInBodySchema.safeParse({ ...asked, connectionRequest: '' }).success).toBe(
      false,
    );
  });

  it('refuses a request without either page, or with anything else', () => {
    expect(googleSignInBodySchema.safeParse({ from: '/new' }).success).toBe(false);
    expect(googleSignInBodySchema.safeParse({ returnTo: '/new' }).success).toBe(false);
    expect(googleSignInBodySchema.safeParse({ ...asked, email: 'ana@example.com' }).success).toBe(
      false,
    );
  });

  it.each([
    ['an address of another site', 'https://other.example/new'],
    ['an address without its scheme', '//other.example/new'],
    ['a path a browser reads as another site', '/\\other.example/new'],
    ['a relative path', 'new'],
    ['nothing', ''],
  ])('refuses to come back to %s', (_, address) => {
    expect(googleSignInBodySchema.safeParse({ ...asked, from: address }).success).toBe(false);
    expect(googleSignInBodySchema.safeParse({ ...asked, returnTo: address }).success).toBe(false);
  });

  it('answers the address of Google that the browser opens', () => {
    const started = { continueTo: 'https://accounts.google.com/o/oauth2/v2/auth?state=a' };

    expect(googleSignInStartedSchema.parse(started)).toEqual(started);
    expect(googleSignInStartedSchema.safeParse({ continueTo: '/new' }).success).toBe(false);
  });

  it('names the fragments a sign-in that did not end well comes back with', () => {
    expect(googleSignInFailed).toBe('google-sign-in-failed');
    expect(googleEmailNotVouched).toBe('google-email-not-vouched');
  });

  it('is served by POST /api/auth/google with 200, 400, 403, 429 and 500 answers', () => {
    expect(googleSignInEndpoint.method).toBe('post');
    expect(googleSignInEndpoint.path).toBe('/api/auth/google');
    expect(googleSignInEndpoint.body).toBe(googleSignInBodySchema);
    expect(Object.keys(googleSignInEndpoint.responses)).toEqual([
      '200',
      '400',
      '403',
      '429',
      '500',
    ]);
  });
});
