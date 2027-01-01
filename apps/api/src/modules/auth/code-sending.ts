import type { RateLimitedBody } from '@qando/contracts';
import type { CodeNotDeliveredBody, SignInCodeSent } from '@qando/contracts/auth';
import type { Response } from 'express';
import { quota } from '../../http/quota.js';
import { answerRateLimited } from '../../http/rate-limit.js';

export type CodeDelivery = 'sent' | 'not-delivered';

const resendAfterSeconds = 30;
const codesPerHour = 5;

/**
 * Sends a code for a key (an email, an account) and answers how it went, or refuses: a new one only
 * after 30 seconds and at most 5 an hour, counted apart by each `codeSending`.
 */
export function codeSending(now: () => Date) {
  const perKey = quota({ gapMs: resendAfterSeconds * 1000, limit: codesPerHour, per: 'hour' }, now);
  return async (
    response: Response<SignInCodeSent | CodeNotDeliveredBody | RateLimitedBody>,
    key: string,
    send: () => Promise<CodeDelivery>,
  ): Promise<void> => {
    const place = perKey.take(key);
    if (!place.granted) {
      answerRateLimited(response, place.retryAfterSeconds);
      return;
    }
    if ((await send()) === 'not-delivered') {
      // A code that never arrived does not count, so "Reenviar código" works at once.
      place.release();
      response.status(502).json({
        error: {
          code: 'CODE_NOT_DELIVERED',
          message: 'The code email could not be delivered',
          details: [],
        },
      });
      return;
    }
    response.status(200).json({ sent: true, resendAfterSeconds });
  };
}
