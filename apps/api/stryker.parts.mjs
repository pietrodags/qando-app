// CI runs the API's mutation testing in these parts and one more, `rest` (`strykerConfig` in
// `stryker.base.mjs` says how). A part's name keeps its results from a run to the next: renamed, it
// starts from scratch, and so does a file that comes to a part. When one part's job nears 20
// minutes of the 30 it is held to, move folders between the parts or add one, by the time of their
// mutants (each one's `duration` in the part's mutation.json, attached to the run).
export const parts = {
  connector: ['src/modules/connector/**/*.ts'],
  'auth-and-http': ['src/modules/auth/**/*.ts', 'src/http/**/*.ts'],
};
