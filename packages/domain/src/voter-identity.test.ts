import { describe, expect, it } from 'vitest';
import { voterIdentityOf } from './voter-identity.js';

describe('voterIdentityOf', () => {
  it.each([
    ['anonymous', true, null],
    ['named', false, null],
    ['anonymous', true, undefined],
    ['named', false, undefined],
  ])(
    'is %s where `anonymous` is %s and nothing else is told (%s)',
    (identity, anonymous, untold) => {
      expect(voterIdentityOf({ anonymous, voterIdentity: untold })).toBe(identity);
    },
  );

  it.each([
    ['anonymous', true],
    ['named', false],
    ['verified', false],
  ] as const)('is the one told: %s', (voterIdentity, anonymous) => {
    expect(voterIdentityOf({ anonymous, voterIdentity })).toBe(voterIdentity);
  });
});
