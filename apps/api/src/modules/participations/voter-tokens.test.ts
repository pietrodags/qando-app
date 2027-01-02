import { voteTokenSchema } from '@qando/contracts';
import { describe, expect, it } from 'vitest';
import { voterTokens } from './voter-tokens.js';

const tokens = voterTokens('a secret of the server');
const ana = { id: '0b7c2f6e-3a52-4f43-9d1e-6f0e2b9a1c11', name: 'Ana' };
const hugo = { id: '5d1e8a90-7c3b-4e2f-8a61-2b9c0d4e6f73', name: 'Hugo' };
const luis = { id: '9c4f1b27-6d0e-4a35-b8f2-1e7d3c5a9b84', name: 'Luis' };

describe('voterTokens', () => {
  it('gives a person the token of the links already sent, whenever it is asked for', () => {
    expect(tokens.of(ana.id)).toBe('KXbeiM2OFLMeY7pcA9gn0Q');
  });

  it('gives a token the voting page takes, another to each person and with each secret', () => {
    const given = [
      tokens.of(ana.id),
      tokens.of(hugo.id),
      voterTokens('another secret of the server').of(ana.id),
    ];

    expect(given.every((token) => voteTokenSchema.safeParse(token).success)).toBe(true);
    expect(new Set(given).size).toBe(3);
  });

  it('finds whose a token is among the people of an event', () => {
    expect(tokens.holderAmong([ana, hugo, luis], tokens.of(hugo.id))).toBe(hugo);
  });

  it.each([
    ['somebody of another event', tokens.of(luis.id)],
    // In base64url it stands for the same 128 bits as Ana's.
    ['nobody, by its last character', `${tokens.of(ana.id).slice(0, -1)}R`],
    ['nobody, with more after it', `${tokens.of(ana.id)}A`],
  ])('finds nobody by the token of %s', (_whose, token) => {
    expect(tokens.holderAmong([ana, hugo], token)).toBeUndefined();
  });
});
