// CI runs the mutation testing of the slowest workspaces in parallel parts, and a file left out
// of every part would lose its mutation testing without any run failing. These tests read the
// settings each part gets from the shared `strykerConfig`.
import { describe, expect, it } from 'vitest';

import { strykerConfig } from './stryker.base.mjs';

const mutate = ['src/**/*.ts', '!src/**/*.test.ts', '!src/main.ts'];
const parts = [['src/a/**/*.ts'], ['src/b/**/*.ts', 'src/c.ts']];

/** The settings of the given part, run as CI runs it (`STRYKER_PART`, `STRYKER_PARTS`). */
function partSettings(part, running = '3') {
  return strykerConfig(
    { breakAt: 70, mutate, parts },
    { STRYKER_PART: part, STRYKER_PARTS: running },
  );
}

describe('strykerConfig', () => {
  it('mutates the given files into one report when the workspace has no parts', () => {
    const config = strykerConfig({ breakAt: 85, mutate }, { STRYKER_PART: '2' });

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
    expect(partSettings('1').mutate).toEqual([
      'src/a/**/*.ts',
      '!src/**/*.test.ts',
      '!src/main.ts',
    ]);
  });

  it('gives a later part its own files minus those of the parts before it', () => {
    expect(partSettings('2').mutate).toEqual([
      'src/b/**/*.ts',
      'src/c.ts',
      '!src/a/**/*.ts',
      '!src/**/*.test.ts',
      '!src/main.ts',
    ]);
  });

  it('gives the part after the listed ones every other file, new files included', () => {
    expect(partSettings('3').mutate).toEqual([
      'src/**/*.ts',
      '!src/a/**/*.ts',
      '!src/b/**/*.ts',
      '!src/c.ts',
      '!src/**/*.test.ts',
      '!src/main.ts',
    ]);
  });

  it('keeps each part in its own incremental report', () => {
    expect(partSettings('1').incrementalFile).toBe('reports/stryker-incremental-part-1.json');
    expect(partSettings('3').incrementalFile).toBe('reports/stryker-incremental-part-3.json');
  });

  it.each(['0', '4', '1.5', 'two', ''])('refuses a part that is not one of them: "%s"', (part) => {
    expect(() => partSettings(part)).toThrow(`STRYKER_PART must be 1 to 3, not "${part}"`);
  });

  it.each(['2', '4'])('refuses a run of another number of parts: %s', (running) => {
    expect(() => partSettings('1', running)).toThrow(
      `There are 3 parts and STRYKER_PARTS says ${running} are run`,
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
    const leaving = [['src/a/**/*.ts', '!src/a/x.ts']];

    expect(() => strykerConfig({ breakAt: 70, mutate, parts: leaving }, {})).toThrow(
      'A part lists the files it takes, not "!src/a/x.ts": files are left out in mutate',
    );
  });

  it.each(['src/a.ts:1-40', 'src/a.ts:1:5-40:2'])(
    'refuses a part of some lines of a file, as its other lines would be in no part: %s',
    (lines) => {
      expect(() => strykerConfig({ breakAt: 70, mutate, parts: [[lines]] }, {})).toThrow(
        `A part takes whole files, not the lines of "${lines}"`,
      );
    },
  );

  it('runs a part on its own when the number of parts run is not said', () => {
    const config = strykerConfig({ breakAt: 70, mutate, parts }, { STRYKER_PART: '1' });

    expect(config.mutate[0]).toBe('src/a/**/*.ts');
  });
});
