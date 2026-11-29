import { type EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';

/** The production build has no development tools (replaces `dev-tools.ts`). */
export function provideDevTools(): EnvironmentProviders {
  return makeEnvironmentProviders([]);
}
