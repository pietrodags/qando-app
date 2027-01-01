import { describe, expect, it } from 'vitest';
import { managementTokenSchema, voteTokenSchema } from './capability-tokens.js';

describe.each([
  ['management token', managementTokenSchema],
  ['vote token', voteTokenSchema],
])('%s', (_name, schema) => {
  it.each([
    ['128 random bits in base64url', 'kQ7vZ2xT9bLm4Np0Rs8wYA'],
    ['256 random bits in base64url', 'kQ7vZ2xT9bLm4Np0Rs8wYAkQ7vZ2xT9bLm4Np0Rs8wY'],
    ['the longest accepted', 'a'.repeat(64)],
    ['dashes and underscores', 'kQ7vZ2xT9bLm4Np0Rs8-_A'],
  ])('accepts %s', (_case, token) => {
    expect(schema.parse(token)).toBe(token);
  });

  it.each([
    ['shorter than 128 bits', 'kQ7vZ2xT9bLm4Np0Rs8wY'],
    ['longer than 64 characters', 'a'.repeat(65)],
    ['characters outside base64url', 'kQ7vZ2xT9bLm4Np0Rs8wY+'],
    ['padding', 'kQ7vZ2xT9bLm4Np0Rs8wYA=='],
    ['spaces around it', ' kQ7vZ2xT9bLm4Np0Rs8wYA'],
    ['a line inside it', 'kQ7vZ2xT9bL\nm4Np0Rs8wYA'],
  ])('rejects %s', (_case, token) => {
    expect(schema.safeParse(token).success).toBe(false);
  });
});
