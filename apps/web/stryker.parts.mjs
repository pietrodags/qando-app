// CI runs the web's mutation testing in these parts and one more, `rest` (`strykerConfig` in
// `stryker.base.mjs` says how). A part's name keeps its results from a run to the next: renamed, it
// starts from scratch, and so does a file that comes to a part. They are balanced by time, measured
// in CI: a file costs about its mutants plus the time of the tests that run against them (each
// mutant's `duration` in the part's mutation.json, attached to the run), so a component with slow
// tests weighs more than its mutants say; the estimate is rough, so read the jobs' times after a
// change. To rebalance when one part's job nears 20 minutes of the 30 it is held to, move files
// between the parts or add one, keeping hundreds of mutants in every part.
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
  // Their tests play the animations.
  motion: [`${ui}/{motion,arrival}.ts`],
  auth: ['src/app/core/auth/**/*.ts', `${ui}/{hover-tip,code-step,toast,calendar-words}.ts`],
  shared: ['src/app/shared/**/*.ts', `${vote}/vote-welcome.ts`],
  // Alone: its component has many mutants.
  'wizard-dates': [`${create}/wizard-dates.ts`],
  'month-grid': [`${create}/{month-grid,day-drag,date-selection,days-from,today}.ts`],
  // Alone: its component has many mutants.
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
  'landing-demos': [`${landing}/{times-demo,tallest,finish-demo,finish-form,details-demo}.ts`],
  'landing-entrance': [`${landing}/{card-lens,entrance}.ts`],
  'landing-tour-row': [`${landing}/tour-row.ts`],
  'landing-demo-card': [`${landing}/{demo-card,lens-pose,clear-corners}.ts`],
  landing: [`${landing}/**/*.ts`],
};
