// The parts of the web's mutation testing in CI (`strykerConfig` in `stryker.base.mjs` says how),
// balanced by time: a file costs about its mutants plus the time of the tests that run against
// them (each mutant's `duration` in the mutation.json of a full run, attached to it), so a
// component with slow tests weighs more than its mutants say. A part's job may take about 22
// minutes, half the 45 it is held to, as runners are at times twice as slow: when one nears it,
// move files between the parts or add one. A file is the smallest part (`strykerConfig` refuses
// lines of one), so a file that nears it alone needs faster tests.
const vote = 'src/app/features/vote';
const create = 'src/app/features/create';
const ui = 'src/app/shared/ui';
export const landing = 'src/app/features/landing';

export const parts = {
  'vote-days': [`${vote}/{vote-days,vote-times,hour-preview,display,my-votes}.ts`],
  'step-stack': [`${ui}/step-stack.ts`],
  'vote-page': [
    `${vote}/{vote-page,calendar-months,time-pages,answers,vote-confirm,vote-thanks,my-vote-link}.ts`,
    `${ui}/long-press.ts`,
  ],
  'scroll-fold': [`${ui}/scroll-fold.ts`],
  'step-pager': [`${ui}/{step-pager,screen-room,hold-repeat}.ts`],
  motion: [`${ui}/{motion,arrival}.ts`],
  auth: ['src/app/core/auth/**/*.ts', `${ui}/{hover-tip,code-step,toast,calendar-words}.ts`],
  'shared-page': [
    `${ui}/{page-focus,page-scroll,page-glide,page-input,give-way,side-slide,day-shape}.ts`,
  ],
  shared: ['src/app/shared/**/*.ts', `${vote}/vote-welcome.ts`],
  'wizard-dates': [`${create}/wizard-dates.ts`],
  'month-grid': [`${create}/{month-grid,day-drag,date-selection,days-from,today}.ts`],
  'hour-column': [`${create}/hour-column.ts`],
  'day-times': [`${create}/{day-times,row-drag,saved-pills}.ts`],
  'wizard-times': [
    `${create}/{wizard-times,wizard-summary,time-columns,column-strip,time-questions,save-offer,option-counter}.ts`,
  ],
  'wizard-finish': [`${create}/{wizard-finish,organizer-name-field,deadline-field}.ts`],
  create: [`${create}/**/*.ts`],
  waves: ['src/app/core/layout/waves-background/**/*.ts'],
  core: ['src/app/core/**/*.ts'],
  manage: ['src/app/features/manage/**/*.ts'],
  // The landing's tests build its whole tour, or play a demo to its end.
  'landing-dates-demo': [`${landing}/{hand,dates-demo,demo-days,take}.ts`],
  'landing-tour': [`${landing}/tour.ts`],
  'landing-times-demo': [`${landing}/times-demo.ts`],
  'landing-demos': [`${landing}/{tallest,finish-demo,finish-form,details-demo}.ts`],
  'landing-card-lens': [`${landing}/card-lens.ts`],
  'landing-entrance': [`${landing}/entrance.ts`],
  'landing-tour-row': [`${landing}/tour-row.ts`],
  'landing-demo-card': [`${landing}/demo-card.ts`],
  'landing-lens': [`${landing}/{lens-pose,clear-corners}.ts`],
  landing: [`${landing}/**/*.ts`],
};
