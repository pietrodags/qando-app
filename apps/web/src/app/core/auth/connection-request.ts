import type { ParamMap } from '@angular/router';

/**
 * The request to connect an application that the page was opened with: its whole query, as the API
 * and the authorization server take it, or none. Any one of the three names is enough: what is left
 * of a request whose address was cut short is still sent and the API says what it is worth, so the
 * person is told to start again where they would otherwise be told nothing.
 */
export function connectionRequestOf(query: ParamMap): string | undefined {
  if (!['response_type', 'client_id', 'sig'].some((name) => query.has(name))) return undefined;
  const request = new URLSearchParams();
  for (const name of query.keys) {
    for (const value of query.getAll(name)) request.append(name, value);
  }
  return request.toString();
}
