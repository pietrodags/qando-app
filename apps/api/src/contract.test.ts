import { endpoints } from '@qando/contracts/openapi';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { testDependencies } from './test/test-dependencies.js';

describe('API contract', () => {
  const app = createApp(testDependencies());
  const appWithDatabaseDown = createApp(testDependencies({ databaseUp: false }));

  it.each(
    endpoints.map((endpoint) => [`${endpoint.method.toUpperCase()} ${endpoint.path}`, endpoint]),
  )('serves %s with the documented answers', async (_name, endpoint) => {
    for (const target of [app, appWithDatabaseDown]) {
      const response = await request(target)[endpoint.method](endpoint.path);

      const documented = endpoint.responses[response.status];
      expect(documented, `status ${response.status} is not in the contract`).toBeDefined();
      expect(documented?.schema.safeParse(response.body).error).toBeUndefined();
    }
  });
});
