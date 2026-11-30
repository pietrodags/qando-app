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

// CI runs the web's mutation testing in nineteen parallel parts (`strykerConfig` in
// `stryker.base.mjs` says how): the eighteen lists below and the last part, which takes
// everything else: results, sign-in, the consent page, "Mis eventos", the token checks, routes
// and the rest. They are balanced by time, measured in CI: a file costs about its mutants plus
// the time of the tests that run against them (each mutant's `duration` in the part's
// `mutation.json`, attached to the run), so a component with slow tests weighs more than its
// mutants say; the estimate is rough, so read the jobs' times after a change. To rebalance when
// one part's job nears 20 minutes of the 30 it is held to, move files between these lists or
// add a list after them, keeping hundreds of mutants in every part; CI starts each part's
// incremental report afresh whenever this file changes, and refuses to run when its parts are
// not as many as here.
const vote = 'src/app/features/vote';
const create = 'src/app/features/create';
const ui = 'src/app/shared/ui';
const parts = [
  // The day and time pickers of the voting page and the list of answers.
  [`${vote}/{vote-days,vote-times,hour-preview,display,my-votes}.ts`],
  // The shared component that stacks the steps, whose tests wait long: half the time of the
  // part above, which it shared until a run from scratch neared the 20 minutes.
  [`${ui}/step-stack.ts`],
  // The voting page itself, its calendar, its time pages and its confirmation, and the shared
  // long press, whose tests wait long too.
  [
    `${vote}/{vote-page,calendar-months,time-pages,answers,vote-confirm,vote-thanks,my-vote-link}.ts`,
    `${ui}/long-press.ts`,
  ],
  // The shared component that folds what does not fit on the screen, whose tests wait the
  // longest: two thirds of the time of the part below, which it shared until a run from
  // scratch neared the 20 minutes.
  [`${ui}/scroll-fold.ts`],
  // The shared components that page what does not fit on the screen and measure the room left,
  // and the press that repeats.
  [`${ui}/{step-pager,screen-room,hold-repeat}.ts`],
  // The motion of the pages (a card unfolding, one content swapped for another) and the
  // arrival on a page, whose tests play the animations.
  [`${ui}/{motion,arrival}.ts`],
  // The session and the tokens kept, and the shared components with the slowest tests after
  // those above: the hover tip, the code's step, the toast and the calendar's words.
  ['src/app/core/auth/**/*.ts', `${ui}/{hover-tip,code-step,toast,calendar-words}.ts`],
  // The rest of the shared components and the voting page's welcome. Until a run from scratch
  // passed the 30 minutes, the three parts from the motion's to this one were one.
  ['src/app/shared/**/*.ts', `${vote}/vote-welcome.ts`],
  // The creation wizard's dates step, whose component has the most mutants after a column of
  // hours.
  [`${create}/wizard-dates.ts`],
  // The calendar of the dates step: its grid, its drag and the dates chosen.
  [`${create}/{month-grid,day-drag,date-selection,days-from,today}.ts`],
  // A column of hours of the times step, the slowest file of the web, and its saved times.
  [`${create}/{hour-column,saved-pills}.ts`],
  // The times of a date in the summary and their drag across a row.
  [`${create}/{day-times,row-drag}.ts`],
  // The rest of the times step and its summary. It shared a part with the two files above until
  // a run from scratch neared the 20 minutes.
  [
    `${create}/{wizard-times,wizard-summary,time-columns,column-strip,time-questions,save-offer,option-counter}.ts`,
  ],
  // The creation wizard's last step: its finish, the organizer's name and the deadline. It
  // shared the next part until a run from scratch passed the 20 minutes.
  [`${create}/{wizard-finish,organizer-name-field,deadline-field}.ts`],
  // The rest of the creation wizard: the smart calendar, its details step, the draft and its
  // page.
  [`${create}/**/*.ts`],
  // The waves drawn behind every page: two thirds of the time of the core services below, which
  // they shared a part with until a run from scratch neared the 20 minutes.
  ['src/app/core/layout/waves-background/**/*.ts'],
  // The rest of the core services: the page's frame, the translations and the access to the
  // API. They shared a part with the shared components until it reached the 30 minutes in a run
  // from scratch.
  ['src/app/core/**/*.ts'],
  // The management page: the final date, the deadline, the emails, the links, cancelling and
  // the options editor. They shared the last part with everything else until it reached the
  // 30 minutes in a run from scratch.
  ['src/app/features/manage/**/*.ts'],
];

const config = strykerConfig({
  breakAt: 70,
  mutate,
  parts,
  vitestConfig: 'vitest-stryker.config.mts',
});

export default {
  ...config,
  // StrykerJS cannot drive `ng test`: Vitest runs the specs it compiles, and this test runner
  // reports each test in the spec file it was written in, so an incremental run reuses the
  // results of the tests whose spec did not change (`stryker-spec-files.mjs`).
  testRunner: 'vitest-spec-files',
  plugins: [...(config.plugins ?? []), './stryker-spec-files.mjs'],
  // The compiled specs are bundles, so Vitest cannot tell which tests import a mutated file.
  vitest: { ...config.vitest, related: false },
  buildCommand: 'ng test --watch=false --dump-virtual-files',
};
