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

describe('package entry points', () => {
  it('offer every endpoint of the OpenAPI document, each in the entry of one area', () => {
    const offered = Object.values(areas).flatMap(endpointsIn);

    expect(new Set(offered)).toEqual(new Set(endpoints));
    expect(offered).toHaveLength(endpoints.length);
  });

  it('keep every area out of the shared entry, which every page of the web downloads', () => {
    const ofAnArea = new Set(Object.values(areas).flatMap((area) => Object.keys(area)));

    expect(Object.keys(shared).filter((name) => ofAnArea.has(name))).toEqual([]);
    expect(endpointsIn(shared)).toEqual([]);
    expect(Object.keys(shared)).not.toContain('endpoints');
  });

  it('do not pull the OpenAPI generator into the browser bundle', () => {
    for (const entry of [shared, ...Object.values(areas)]) {
      expect(Object.keys(entry)).not.toContain('createOpenApiDocument');
    }
  });
});
