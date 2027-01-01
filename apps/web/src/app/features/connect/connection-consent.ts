import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, Service, inject } from '@angular/core';
import { type ConnectingApplication, connectingApplicationEndpoint } from '@qando/contracts/auth';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiError } from '../../core/api/api-resource';

/** `expired` also stands for a request the authorization server did not sign. */
export type NothingToAllow = 'expired' | 'signed-out';

/** The authorization server's route for the account's answer, which is not the API's own. */
const CONSENT_ROUTE = '/api/auth/oauth2/consent';

/** Addresses a browser runs or draws by itself instead of opening them: never followed. */
const NEVER_OPENED = new Set(['javascript:', 'data:', 'vbscript:', 'blob:']);

const PAGES = new Set(['http:', 'https:']);

/**
 * Both methods take the request as the page's address carries it, whole, and reject with the error
 * itself on a failure (an HTTP error, whose rate limit the page can then count down).
 */
@Service()
export class ConnectionConsent {
  private readonly api = inject(ApiClient);
  private readonly http = inject(HttpClient);
  private readonly page = inject(DOCUMENT);

  async application(connectionRequest: string): Promise<ConnectingApplication | NothingToAllow> {
    try {
      return await this.api.send(connectingApplicationEndpoint, {
        params: {},
        body: { connectionRequest },
      });
    } catch (error: unknown) {
      const status = apiError(connectingApplicationEndpoint, error)?.status;
      if (status === 410) return 'expired';
      if (status === 401) return 'signed-out';
      throw error;
    }
  }

  /**
   * Either way the authorization server says where the browser goes on (`returnTo`): back to the
   * application, with the access or the refusal. `stays` when that is no page's address: the system
   * hands it to an application installed on the computer, and the browser stays here. Rejects when
   * the address would run in this page.
   */
  async answer(
    connectionRequest: string,
    allow: boolean,
  ): Promise<{ readonly returnTo: string; readonly stays: boolean } | NothingToAllow> {
    let answered: unknown;
    try {
      answered = await firstValueFrom(
        this.http.post<unknown>(CONSENT_ROUTE, { accept: allow, oauth_query: connectionRequest }),
      );
    } catch (error: unknown) {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 401) return 'signed-out';
        if (error.status === 400 && reasonOf(error.error) === 'invalid_signature') return 'expired';
      }
      throw error;
    }
    const returnTo = fieldOf(answered, 'url');
    const taken = typeof returnTo === 'string' ? this.taken(returnTo) : 'never';
    if (typeof returnTo !== 'string' || taken === 'never') {
      throw new Error('The authorization server gave no address to go on at');
    }
    return { returnTo, stays: taken === 'program' };
  }

  private taken(address: string): 'page' | 'program' | 'never' {
    if (address === '') return 'never';
    // Read as the browser will: against this page's address, spaces and tabs dropped.
    const { protocol } = new URL(address, this.page.baseURI);
    if (NEVER_OPENED.has(protocol)) return 'never';
    return PAGES.has(protocol) ? 'page' : 'program';
  }
}

function reasonOf(body: unknown): unknown {
  return fieldOf(body, 'error');
}

function fieldOf(body: unknown, name: string): unknown {
  return (body as Readonly<Record<string, unknown>> | null | undefined)?.[name];
}
