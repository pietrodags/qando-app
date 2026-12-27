import { describe, expect, it } from 'vitest';
import { voterIdentityOf } from './voter-identity.js';

describe('voterIdentityOf', () => {
  it.each([
    ['anonymous', true],
    ['named', false],
    ['named', undefined],
  ])('is %s where only `anonymous` may be told, as %s', (identity, anonymous) => {
    expect(voterIdentityOf({ anonymous })).toBe(identity);
  });

  it.each([
    ['anonymous', false],
    ['named', true],
    ['verified', undefined],
  ] as const)('is the one told, %s, whatever `anonymous` says', (voterIdentity, anonymous) => {
    expect(voterIdentityOf({ anonymous, voterIdentity })).toBe(voterIdentity);
  });
});
