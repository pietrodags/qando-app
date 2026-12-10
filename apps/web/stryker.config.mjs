import { strykerConfig } from '../../stryker.base.mjs';

// The development-only pages and the tests' helpers are tools, not product: left out of the
// build and of the score. The waves' drawing is data (the points of each ribbon), not logic,
// and is built when its module loads, so each of its mutants would run the whole suite.
const mutate = [
  'src/**/*.ts',
  '!src/**/*.spec.ts',
  '!src/main.ts',
  '!src/app/dev/**',
  '!src/test/**',
  '!src/app/core/layout/waves-background/wave-compositions.ts',
];

// CI runs the web's mutation testing in parallel parts (`strykerConfig` in `stryker.base.mjs` says
// how): the lists below and a last part, which takes everything else. They are balanced by time,
// measured in CI: a file costs about its mutants plus the time of the tests that run against them
// (each mutant's `duration` in the part's mutation.json, attached to the run), so a component
// with slow tests weighs more than its mutants say; the estimate is rough, so read the jobs' times
// after a change. To rebalance when one part's job nears 20 minutes of the 30 it is held to, move
// files between these lists or add a list after them, keeping hundreds of mutants in every part; CI
// starts each part's incremental report afresh whenever this file changes, and refuses to run when
// its parts are not as many as here.
const vote = 'src/app/features/vote';
const create = 'src/app/features/create';
const ui = 'src/app/shared/ui';
const landing = 'src/app/features/landing';
const parts = [
  [`${vote}/{vote-days,vote-times,hour-preview,display,my-votes}.ts`],
  // Alone: its tests wait long.
  [`${ui}/step-stack.ts`],
  // The long press's tests wait long too.
  [
    `${vote}/{vote-page,calendar-months,time-pages,answers,vote-confirm,vote-thanks,my-vote-link}.ts`,
    `${ui}/long-press.ts`,
  ],
  // Alone: its tests wait long.
  [`${ui}/scroll-fold.ts`],
  [`${ui}/{step-pager,screen-room,hold-repeat}.ts`],
  // Their tests play the animations.
  [`${ui}/{motion,arrival}.ts`],
  // With the shared components whose tests are slow.
  ['src/app/core/auth/**/*.ts', `${ui}/{hover-tip,code-step,toast,calendar-words}.ts`],
  ['src/app/shared/**/*.ts', `${vote}/vote-welcome.ts`],
  // Alone: its component has many mutants.
  [`${create}/wizard-dates.ts`],
  [`${create}/{month-grid,day-drag,date-selection,days-from,today}.ts`],
  // Alone: its component has many mutants.
  [`${create}/hour-column.ts`],
  [`${create}/{day-times,row-drag,saved-pills}.ts`],
  [
    `${create}/{wizard-times,wizard-summary,time-columns,column-strip,time-questions,save-offer,option-counter}.ts`,
  ],
  [`${create}/{wizard-finish,organizer-name-field,deadline-field}.ts`],
  [`${create}/**/*.ts`],
  ['src/app/core/layout/waves-background/**/*.ts'],
  ['src/app/core/**/*.ts'],
  ['src/app/features/manage/**/*.ts'],
  // The landing's tests build its whole tour, or play a demo to its end.
  [`${landing}/{hand,dates-demo,demo-days,take}.ts`],
  [`${landing}/tour.ts`],
  [`${landing}/{times-demo,tallest,finish-demo,finish-form,details-demo}.ts`],
  [`${landing}/{tour-row,card-lens}.ts`],
  [`${landing}/{demo-card,lens-pose,clear-corners}.ts`],
  [`${landing}/**/*.ts`],
];

const config = strykerConfig({
  breakAt: 70,
  mutate,
  parts,
});
// The landing's tests play its demos on the wizard's own steps: run against the other folders'
// mutants, they take more time than all the rest and kill hardly any.
const withLanding =
  process.env.STRYKER_PART === undefined ||
  config.mutate.some((pattern) => pattern.startsWith(landing));

export default {
  ...config,
  testRunner: 'vitest-spec-files',
  plugins: [...(config.plugins ?? []), './stryker-spec-files.mjs'],
  vitest: {
    configFile: withLanding
      ? 'vitest-stryker.config.mts'
      : 'vitest-stryker-without-landing.config.mts',
    // The compiled specs are bundles, so Vitest cannot tell which tests import a mutated file.
    related: false,
  },
  buildCommand: 'ng test --watch=false --dump-virtual-files',
};
