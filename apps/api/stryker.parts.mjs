// CI runs the API's mutation testing in these parts and one more, `rest` (`strykerConfig` in
// `stryker.base.mjs` says how). A part's name keeps its results from a run to the next: renamed, it
// starts from scratch, and so does a file that comes to a part. They are balanced by the time of
// each mutant measured in CI (its `duration` in the part's mutation.json, attached to the run):
// about 1,300 to 1,600 seconds each in a run from scratch, where a value built when its module
// loads costs the time of every test of the API. To rebalance when one part's job nears 20 minutes
// of the 30 it is held to, move folders between the parts or add one.
export const parts = {
  connector: ['src/modules/connector/**/*.ts'],
  'auth-and-http': ['src/modules/auth/**/*.ts', 'src/http/**/*.ts'],
};
