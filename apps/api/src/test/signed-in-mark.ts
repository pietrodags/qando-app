import { expect } from 'vitest';

export const markSet: unknown = expect.stringMatching(
  /^qando\.signed_in=[\w-]{22}; Max-Age=7776000; Path=\/; Expires=[^;]+; SameSite=Lax$/,
);

export const markCleared =
  'qando.signed_in=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
