import { HttpErrorResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import {
  type DateInterpretation,
  dateInterpretationEndpoint,
} from '@qando/contracts/date-interpretations';
import { ApiClient } from '../../core/api/api-client';

const TIME_LIMIT_MS = 10_000;

export type PhraseRead =
  | { readonly kind: 'read'; readonly reading: DateInterpretation }
  | { readonly kind: 'limited' }
  | { readonly kind: 'failed' };

@Service()
export class PhraseReader {
  private readonly api = inject(ApiClient);

  /** Never rejects: a phrase left unread says why. */
  async read(text: string, timeZone?: string): Promise<PhraseRead> {
    try {
      const reading = await this.api.send(dateInterpretationEndpoint, {
        params: {},
        body: {
          text,
          timeZone: timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
          region: new Intl.Locale(navigator.language).region,
        },
        within: TIME_LIMIT_MS,
      });
      return { kind: 'read', reading };
    } catch (error) {
      const limited = error instanceof HttpErrorResponse && error.status === 429;
      return { kind: limited ? 'limited' : 'failed' };
    }
  }
}
