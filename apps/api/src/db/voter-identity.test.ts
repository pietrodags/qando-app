import { describe, expect, it } from 'vitest';
import { voterIdentityOf } from './voter-identity.js';

describe('voterIdentityOf', () => {
  it.each([
    ['anonymous', true],
    ['named', false],
  ])('reads an event stored with `anonymous` alone as %s', (identity, anonymous) => {
    expect(voterIdentityOf({ anonymous, voterIdentity: null })).toBe(identity);
  });

  it.each(['named', 'verified'] as const)('reads the way stored: %s', (voterIdentity) => {
    expect(voterIdentityOf({ anonymous: false, voterIdentity })).toBe(voterIdentity);
  });
});
