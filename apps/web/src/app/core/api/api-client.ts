import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import {
  successBodyOf,
  urlOf,
  type Endpoint,
  type HeadersOf,
  type ParamsOf,
  type RequestBodyOf,
  type SuccessBody,
} from '@qando/contracts';
import { firstValueFrom, timeout } from 'rxjs';

export interface ApiRequest<E extends Endpoint> {
  readonly params: ParamsOf<E>;
  readonly headers?: HeadersOf<E>;
  readonly body?: RequestBodyOf<E>;
  /** The milliseconds the answer is waited for before the request is given up; no limit when absent. */
  readonly within?: number;
}

/**
 * For the actions a page takes; the reads a page shows go through `apiResource`. Rejects with the
 * HTTP error, whose documented answer `apiError` reads, or with a timeout once `within` has passed.
 */
@Service()
export class ApiClient {
  private readonly http = inject(HttpClient);

  send<E extends Endpoint>(endpoint: E, request: ApiRequest<E>): Promise<SuccessBody<E>> {
    const answer = this.http.request(
      endpoint.method.toUpperCase(),
      urlOf(endpoint, request.params),
      {
        headers: (request.headers ?? {}) as Readonly<Record<string, string>>,
        body: request.body,
      },
    );
    return firstValueFrom(
      request.within === undefined ? answer : answer.pipe(timeout(request.within)),
    ).then((body) => successBodyOf(endpoint, body));
  }
}
