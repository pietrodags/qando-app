import { z } from 'zod';
import type { EndpointResponse } from './endpoint.js';

/**
 * `code` is the stable value clients branch on; `message` is for people reading logs, never shown
 * as UI copy. `shape` adds an error's own fields, or narrows `details` to the problems it lists.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- `const Code` keeps the literal code in the schema's type
export function errorBodySchema<const Code extends string, Shape extends z.ZodRawShape>(
  code: Code,
  shape: Shape,
) {
  return z.object({
    error: z
      .object({ code: z.literal(code), message: z.string(), details: z.array(z.unknown()) })
      .extend(shape),
  });
}

export const internalErrorSchema = errorBodySchema('INTERNAL_ERROR', {}).meta({
  id: 'InternalError',
  description: 'The request failed unexpectedly; it can be retried.',
});

export type InternalErrorBody = z.infer<typeof internalErrorSchema>;

export const unauthenticatedSchema = errorBodySchema('UNAUTHENTICATED', {}).meta({
  id: 'Unauthenticated',
  description: 'The request carries no credential that could grant it.',
});

/** Where the part is and the path to it inside; never its value, which may be personal data. */
export const fieldProblemSchema = z
  .object({
    code: z.literal('INVALID_FIELD'),
    in: z.enum(['path', 'header', 'body']),
    path: z.array(z.union([z.string(), z.number()])),
  })
  .meta({ id: 'FieldProblem', description: 'A part of the request that breaks its schema.' });

export type FieldProblem = z.infer<typeof fieldProblemSchema>;

export const validationFailedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(fieldProblemSchema),
}).meta({
  id: 'ValidationFailed',
  description:
    'The request breaks the contract (e.g. a path with broken percent-encoding, a body that is not JSON).',
});

export type ValidationFailedBody = z.infer<typeof validationFailedSchema>;

export const rateLimitedSchema = errorBodySchema('RATE_LIMITED', {}).meta({
  id: 'RateLimited',
  description:
    'Too many requests from this address; the `Retry-After` header says how many seconds to wait.',
});

export type RateLimitedBody = z.infer<typeof rateLimitedSchema>;

export const foreignPageSchema = errorBodySchema('FORBIDDEN', {}).meta({
  id: 'ForeignPage',
  description: 'The request was sent from a page of another site, or without `Origin`.',
});

export type ForeignPageBody = z.infer<typeof foreignPageSchema>;

/** The 403 answer of every endpoint only qando's pages may call. */
export const foreignPageResponse = {
  description: 'The request was sent from a page of another site',
  schema: foreignPageSchema,
} as const satisfies EndpointResponse;

/** For every endpoint opened with a capability link or token, which could be guessed. */
export const rateLimitedResponse = {
  description: 'Too many requests from this address',
  schema: rateLimitedSchema,
  headers: z.object({
    'Retry-After': z
      .int()
      .min(1)
      .meta({ description: 'Seconds to wait before the next request is answered.' }),
  }),
} as const satisfies EndpointResponse;
