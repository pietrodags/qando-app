// CI runs the mutation testing of the slowest workspaces in parallel parts, and a file left out
// of every part would lose its mutation testing without any run failing. These tests read the
// settings each part gets from the shared `strykerConfig`.
import { globSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parts as apiParts } from './apps/api/stryker.parts.mjs';
import { parts as webParts } from './apps/web/stryker.parts.mjs';
import { partNames, strykerConfig } from './stryker.base.mjs';

const mutate = ['src/**/*.ts', '!src/**/*.test.ts', '!src/main.ts'];
const parts = { first: ['src/a/**/*.ts'], second: ['src/b/**/*.ts', 'src/c.ts'] };

function partSettings(part) {
  return strykerConfig({ breakAt: 70, mutate, parts }, { STRYKER_PART: part });
}

describe('strykerConfig', () => {
  it('mutates the given files into one report when the workspace has no parts', () => {
    const config = strykerConfig({ breakAt: 85, mutate }, { STRYKER_PART: 'second' });

    expect(config.mutate).toEqual(mutate);
    expect(config.incrementalFile).toBe('reports/stryker-incremental.json');
    expect(config.thresholds).toEqual({ high: 90, low: 85, break: 85 });
  });

  it('mutates every file into one report when no part is asked for, as a local run', () => {
    const config = strykerConfig({ breakAt: 70, mutate, parts }, {});

    expect(config.mutate).toEqual(mutate);
    expect(config.incrementalFile).toBe('reports/stryker-incremental.json');
  });

  it('gives the first part its own files, without the files left out of every part', () => {
    expect(partSettings('first').mutate).toEqual([
      'src/a/**/*.ts',
      '!src/**/*.test.ts',
      '!src/main.ts',
    ]);
  });

  it('gives a later part its own files minus those of the parts before it', () => {
    expect(partSettings('second').mutate).toEqual([
      'src/b/**/*.ts',
      'src/c.ts',
      '!src/a/**/*.ts',
      '!src/**/*.test.ts',
      '!src/main.ts',
    ]);
  });

  it('gives the part after the listed ones every other file, new files included', () => {
    expect(partSettings('rest').mutate).toEqual([
      'src/**/*.ts',
      '!src/a/**/*.ts',
      '!src/b/**/*.ts',
      '!src/c.ts',
      '!src/**/*.test.ts',
      '!src/main.ts',
    ]);
  });

  it('keeps each part in its own incremental report', () => {
    expect(partSettings('first').incrementalFile).toBe(
      'reports/stryker-incremental-part-first.json',
    );
    expect(partSettings('rest').incrementalFile).toBe('reports/stryker-incremental-part-rest.json');
  });

  it('holds each part to the threshold on its own', () => {
    expect(partSettings('second').thresholds.break).toBe(70);
  });

  it.each(['third', '1', 'toString', ''])(
    'refuses a part that is not one of them: "%s"',
    (part) => {
      expect(() => partSettings(part)).toThrow(
        `STRYKER_PART must be one of first, second, rest, not "${part}"`,
      );
    },
  );

  it('refuses a listed part with the name of the one that takes every other file', () => {
    const named = { first: ['src/a/**/*.ts'], rest: ['src/b/**/*.ts'] };

    expect(() => strykerConfig({ breakAt: 70, mutate, parts: named }, {})).toThrow(
      'No part can be named "rest": it is the part that takes every other file',
    );
  });

  // Each part puts the files `mutate` leaves out after its own, and the files of the lists
  // before it after an "!", so these shapes would leave a file in no part.
  it('refuses a file taken back after one left out, which no part would mutate', () => {
    const takenBack = ['src/**/*.ts', '!src/seed/**', 'src/seed/keep.ts'];

    expect(() => strykerConfig({ breakAt: 70, mutate: takenBack, parts }, {})).toThrow(
      'With parts, the patterns of mutate that leave files out come after every file: "src/seed/keep.ts" comes after one',
    );
  });

  it('refuses a part that leaves files out, which the parts after it would not take', () => {
    const leaving = { first: ['src/a/**/*.ts', '!src/a/x.ts'] };

    expect(() => strykerConfig({ breakAt: 70, mutate, parts: leaving }, {})).toThrow(
      'A part lists the files it takes, not "!src/a/x.ts": files are left out in mutate',
    );
  });

  it.each(['src/a.ts:1-40', 'src/a.ts:1:5-40:2'])(
    'refuses a part of some lines of a file, as its other lines would be in no part: %s',
    (lines) => {
      expect(() => strykerConfig({ breakAt: 70, mutate, parts: { first: [lines] } }, {})).toThrow(
        `A part takes whole files, not the lines of "${lines}"`,
      );
    },
  );
});

describe('partNames', () => {
  it('names the listed parts and the one that takes every other file', () => {
    expect(partNames(parts)).toEqual(['first', 'second', 'rest']);
  });
});

describe.each([
  ['apps/web', webParts],
  ['apps/api', apiParts],
])('the parts of %s', (workspace, its) => {
  // A part left without files would run nothing and pass.
  it.each(Object.entries(its))('%s takes files that exist', (_name, patterns) => {
    for (const pattern of patterns) {
      expect(globSync(pattern, { cwd: workspace }), pattern).not.toEqual([]);
    }
  });
});
