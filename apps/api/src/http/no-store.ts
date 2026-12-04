import type { RequestHandler } from 'express';

/** Goes before a route's other middleware, so their refusals are `no-store` too. */
export const noStore: RequestHandler = (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
};
