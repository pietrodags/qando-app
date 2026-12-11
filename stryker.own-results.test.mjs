import { describe, expect, it } from 'vitest';

import { ownResults } from './stryker.own-results.mjs';

const mutate = ['src/app/**/*.ts', '!src/app/{tour,hand}.ts', '!src/**/*.spec.ts'];

const report = (...files) => ({
  schemaVersion: '1.0',
  files: Object.fromEntries(files.map((file) => [file, { source: file, mutants: [] }])),
  testFiles: { 'src/app/tour.spec.ts': { tests: [] } },
});

describe('ownResults', () => {
  it('keeps the results of the files the run mutates', () => {
    const own = report('src/app/card.ts', 'src/app/vote/days.ts');

    expect(ownResults(own, mutate)).toEqual(own);
  });

  it('leaves out those of a file that went to another part', () => {
    expect(ownResults(report('src/app/card.ts', 'src/app/tour.ts'), mutate)).toEqual(
      report('src/app/card.ts'),
    );
  });

  it('leaves out those of a file that no pattern takes', () => {
    expect(ownResults(report('src/app/card.ts', 'src/main.ts'), mutate)).toEqual(
      report('src/app/card.ts'),
    );
  });

  it('keeps a file taken by a pattern after one that leaves it out, as StrykerJS does', () => {
    expect(ownResults(report('src/a.ts'), ['src/*.ts', '!src/a.ts', 'src/a.ts'])).toEqual(
      report('src/a.ts'),
    );
  });
});
