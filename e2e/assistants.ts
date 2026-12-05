import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  Client,
  StreamableHTTPClientTransport,
  type CallToolResult,
  type FetchLike,
} from '@modelcontextprotocol/client';
import type { APIRequestContext, BrowserContext } from '@playwright/test';

export const everyPermission = 'events:read events:manage offline_access';

/** What every request of the scenario carries: its client address and, once set, its time. */
export type ScenarioHeaders = () => Record<string, string>;

export interface ToolAnswer {
  readonly text: string;
  readonly data: unknown;
  readonly error: boolean;
}

/**
 * `unauthorized` holds the challenge of the connector's `401`, its `WWW-Authenticate` header, which
 * says where to ask for access.
 */
export type Called = { readonly answered: ToolAnswer } | { readonly unauthorized: string };

function textOf({ content }: CallToolResult): string {
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
}

export interface AccessClaims {
  readonly sub: string;
  readonly aud: string;
  readonly scope: string;
}

/**
 * Its document is published nowhere: the API of a run answers the one of any
 * `https://<host>.example/<name>.json` itself (`QANDO_TEST_APPLICATIONS`, api-process.ts).
 */
export class Assistant {
  /** The address of the document it publishes. */
  readonly address: string;
  readonly redirectUri: string;
  #pending: { readonly verifier: string; readonly state: string } | undefined;
  #token: string | undefined;

  constructor(
    readonly name: string,
    /** The site qando is served at. */
    private readonly origin: string,
    private readonly scenario: ScenarioHeaders,
  ) {
    const site = `https://${randomBytes(6).toString('hex')}.example`;
    this.address = `${site}/${name}.json`;
    this.redirectUri = `${site}/callback`;
  }

  get host(): string {
    return new URL(this.address).host;
  }

  get connector(): string {
    return `${this.origin}/api/mcp`;
  }

  /** Whether it made a request whose answer no step has read yet. */
  get waits(): boolean {
    return this.#pending !== undefined;
  }

  /** Whether it holds an access token, which may no longer work. */
  get connected(): boolean {
    return this.#token !== undefined;
  }

  /** Makes a request to connect: the address, on qando's site, to send the browser to. */
  request(): string {
    const verifier = randomBytes(32).toString('base64url');
    this.#pending = { verifier, state: randomUUID() };
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: this.address,
      redirect_uri: this.redirectUri,
      scope: everyPermission,
      state: this.#pending.state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: this.connector,
    });
    return `/api/auth/oauth2/authorize?${query.toString()}`;
  }

  isReturn(address: string): boolean {
    return address.startsWith(`${this.redirectUri}?`);
  }

  /**
   * `client` stands for the application's server: it must hold no cookie of the session that
   * allowed it. `refused` is the reason the browser came back without a code; a code the exchange
   * refuses throws.
   */
  async answer(
    client: APIRequestContext,
    returned: string,
    clientAddress: string,
  ): Promise<{ readonly access: AccessClaims } | { readonly refused: string }> {
    const pending = this.#pending;
    if (pending === undefined) throw new Error(`${this.name} made no request to connect`);
    if (!this.isReturn(returned)) throw new Error(`${this.name} was not sent back: ${returned}`);
    const answer = new URL(returned).searchParams;
    if (answer.get('state') !== pending.state) {
      throw new Error(`${this.name} was sent back with another request's state`);
    }
    this.#pending = undefined;
    const code = answer.get('code');
    if (code === null) return { refused: answer.get('error') ?? '' };

    const exchanged = await client.post('/api/auth/oauth2/token', {
      headers: { 'x-forwarded-for': clientAddress },
      form: {
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.redirectUri,
        client_id: this.address,
        code_verifier: pending.verifier,
        resource: this.connector,
      },
    });
    if (exchanged.status() !== 200) {
      throw new Error(`The code was refused: ${exchanged.status()} ${await exchanged.text()}`);
    }
    const { access_token: token } = (await exchanged.json()) as { access_token: string };
    this.#token = token;
    const claims = token.split('.')[1] ?? '';
    return { access: JSON.parse(Buffer.from(claims, 'base64url').toString()) as AccessClaims };
  }

  async call(name: string, args: Record<string, unknown> = {}): Promise<Called> {
    let challenge: string | undefined;
    const fetch: FetchLike = async (url, init) => {
      const headers = new Headers(init?.headers);
      for (const [header, value] of Object.entries(this.scenario())) headers.set(header, value);
      const response = await globalThis.fetch(url, { ...init, headers });
      // The client's error on a refused request does not carry the answer's headers.
      if (response.status === 401) challenge = response.headers.get('www-authenticate') ?? '';
      return response;
    };
    const token = this.#token;
    const client = new Client(
      { name: this.name, version: '1.0.0' },
      // The API's own tests serve the 2025 revisions too.
      { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    );
    const transport = new StreamableHTTPClientTransport(new URL(this.connector), {
      fetch,
      ...(token !== undefined && { authProvider: { token: () => Promise.resolve(token) } }),
    });
    try {
      await client.connect(transport);
      // Read so that the client checks the tool's data against the shape announced there.
      await client.listTools();
      const result = await client.callTool({ name, arguments: args });
      return {
        answered: {
          text: textOf(result),
          data: result.structuredContent,
          error: result.isError === true,
        },
      };
    } catch (error) {
      if (challenge !== undefined) return { unauthorized: challenge };
      throw error;
    } finally {
      await client.close();
    }
  }
}

const applicationPage = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Application</title></head>
  <body><main><h1>Back in the application</h1></main></body>
</html>`;

export class Assistants {
  readonly #named = new Map<string, Assistant>();

  constructor(
    private readonly origin: string,
    private readonly scenario: ScenarioHeaders,
  ) {}

  named(name: string): Assistant {
    const known = this.#named.get(name);
    if (known) return known;
    const assistant = new Assistant(name, this.origin, this.scenario);
    this.#named.set(name, assistant);
    return assistant;
  }

  /** "The assistant" of the steps that name none: the one application the scenario connected. */
  get connected(): Assistant {
    const connected = [...this.#named.values()].filter((assistant) => assistant.connected);
    const [assistant] = connected;
    if (connected.length !== 1 || !assistant) {
      throw new Error(`The scenario connected ${connected.length} applications, not one`);
    }
    return assistant;
  }

  /** Answers every application's page in `context`: no request leaves for `.example`. */
  async serveIn(context: BrowserContext): Promise<void> {
    await context.route(/^https:\/\/[^/]+\.example\//, (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: applicationPage }),
    );
  }
}
