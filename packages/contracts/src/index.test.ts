import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as auth from './auth/index.js';
import * as dateInterpretations from './date-interpretations/index.js';
import * as health from './health/index.js';
import * as shared from './index.js';
import * as management from './management/index.js';
import { endpoints } from './openapi.js';
import * as publicEvents from './public-events/index.js';
import * as results from './results/index.js';

const areas = { auth, dateInterpretations, health, management, publicEvents, results };

function endpointsIn(entry: object): unknown[] {
  return Object.entries(entry)
    .filter(([name]) => name.endsWith('Endpoint') && name !== 'defineEndpoint')
    .map(([, endpoint]) => endpoint as unknown);
}

/** The package's files an entry brings with it, types aside, itself among them. */
function filesBehind(entry: string, found = new Set<string>()): string[] {
  if (!found.has(entry)) {
    found.add(entry);
    const code = readFileSync(join(import.meta.dirname, entry), 'utf8');
    for (const [, path = ''] of code.matchAll(/(?<!import type [^;]*)from '(\.[^']+)\.js';/g)) {
      filesBehind(join(dirname(entry), `${path}.ts`), found);
    }
  }
  return [...found];
}

describe('package entry points', () => {
  it('offer every endpoint of the OpenAPI document, each in the entry of one area', () => {
    const offered = Object.values(areas).flatMap(endpointsIn);

    expect(new Set(offered)).toEqual(new Set(endpoints));
    expect(offered).toHaveLength(endpoints.length);
  });

  it.each(['index.ts', 'auth/index.ts'])(
    'keep the other areas out of %s, which every page of the web downloads first',
    (entry) => {
      const shared = /^(auth\/)?[^/]+$/;

      expect(filesBehind(entry).filter((file) => !shared.test(file))).toEqual([]);
    },
  );

  it('do not pull the OpenAPI generator into the browser bundle', () => {
    for (const entry of [shared, ...Object.values(areas)]) {
      expect(Object.keys(entry)).not.toContain('createOpenApiDocument');
    }
  });
});
