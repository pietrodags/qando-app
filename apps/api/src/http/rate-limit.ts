import type { RateLimitedBody } from '@qando/contracts';
import type { RequestHandler, Response } from 'express';
import { ipKeyGenerator, rateLimit, type AugmentedRequest } from 'express-rate-limit';
import { quota } from './quota.js';

const capabilityLimit = 60;
const minute = 60_000;

export interface RequestLimit {
  readonly limit: number;
  readonly windowMs: number;
}

/**
 * Refuses before the route, so a refusal costs no database work. IPv6 addresses are counted per
 * /56 network, so one client cannot rotate them. Each window starts with the first request it
 * counts. The count lives in memory: the API runs as one instance.
 */
export function requestLimit({ limit, windowMs }: RequestLimit): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: false,
    legacyHeaders: false,
    handler: (request, response: Response<RateLimitedBody>) => {
      answerRateLimited(response, secondsUntil((request as AugmentedRequest).rateLimit?.resetTime));
    },
  });
}

/**
 * Unlike `requestLimit`'s window, the hour slides: each request stops counting when it is an hour
 * old, and a refused one counts nothing. Counted on the system's clock, like every limit per
 * address here.
 */
export function rollingHourLimit(perHour: number): RequestHandler {
  const perAddress = quota({ gapMs: 0, limit: perHour, per: 'hour' }, () => new Date());
  return (request, response: Response<RateLimitedBody>, next) => {
    const answer = perAddress.take(ipKeyGenerator(String(request.ip), 56));
    if (!answer.granted) {
      answerRateLimited(response, answer.retryAfterSeconds);
      return;
    }
    next();
  };
}

export function answerRateLimited(
  response: Response<RateLimitedBody>,
  retryAfterSeconds: number,
): void {
  response.set('Retry-After', String(retryAfterSeconds));
  response.set('Cache-Control', 'no-store');
  response.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests', details: [] },
  });
}

/**
 * One instance counts together every route it is mounted on: whoever guesses capability links or
 * tokens gets nothing from changing the event or the endpoint.
 */
export function capabilityRateLimit(): RequestHandler {
  return requestLimit({ limit: capabilityLimit, windowMs: minute });
}

/**
 * At least one: an answer of 0 would invite a retry now. The memory store always knows when the
 * window ends; without it the answer is one second.
 */
function secondsUntil(resetTime: Date | undefined): number {
  const left = (resetTime?.getTime() ?? 0) - Date.now();
  return Math.max(1, Math.ceil(left / 1000));
}
