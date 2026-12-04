import { HttpErrorResponse, httpResource, type HttpResourceRef } from '@angular/common/http';
import {
  errorResponseOf,
  successBodyOf,
  urlOf,
  type Endpoint,
  type ErrorResponse,
  type ParamsOf,
  type SuccessBody,
} from '@qando/contracts';

type GetEndpoint = Endpoint & { readonly method: 'get' };

type ParamsArgument<E extends GetEndpoint> = E['params'] extends object
  ? [params: () => ParamsOf<E>]
  : [];

/** Read again when its parameters change. Must run in an injection context, like `httpResource`. */
export function apiResource<E extends GetEndpoint>(
  endpoint: E,
  ...[params]: ParamsArgument<E>
): HttpResourceRef<SuccessBody<E> | undefined> {
  return httpResource(() => urlOf(endpoint, params?.() ?? ({} as ParamsOf<E>)), {
    parse: (body) => successBodyOf(endpoint, body),
  });
}

/** Undefined when the request never reached the API or the answer is not in the contract. */
export function apiError<E extends Endpoint>(
  endpoint: E,
  error: unknown,
): ErrorResponse<E> | undefined {
  return error instanceof HttpErrorResponse
    ? errorResponseOf(endpoint, error.status, error.error)
    : undefined;
}
