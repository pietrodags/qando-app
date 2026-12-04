import type { Endpoint } from '@qando/contracts';

/** `/api/events/{id}` becomes Express's `/api/events/:id`. */
export function routePath(endpoint: Endpoint): string {
  return endpoint.path.replace(/\{(\w+)\}/g, ':$1');
}
