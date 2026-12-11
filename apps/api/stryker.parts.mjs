// The parts of the API's mutation testing in CI (`strykerConfig` in `stryker.base.mjs` says how).
// When one part's job nears 20 minutes of the 30 it is held to, move folders between the parts or
// add one, by the time of their mutants (each one's `duration` in the mutation.json of a full run,
// attached to it).
export const parts = {
  connector: ['src/modules/connector/**/*.ts'],
  'auth-and-http': ['src/modules/auth/**/*.ts', 'src/http/**/*.ts'],
};
