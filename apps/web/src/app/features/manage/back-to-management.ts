import { inject } from '@angular/core';
import { Router } from '@angular/router';
import type { CarriedState } from '../../shared/ui/back-link';
import type { OptionsSave } from './event-management';

export type OptionsNotSaved = Extract<OptionsSave, 'votedMeanwhile' | 'optionsOutdated'>;

/**
 * Replaces the page on screen in the history. `notSaved` reaches the page through
 * `notSavedOnArrival`; `carried` is what the editor's way back holds, for the page to keep its own
 * arrow.
 */
export function backToManagement(
  router: Router,
  eventId: string,
  notSaved: OptionsNotSaved | null = null,
  carried: CarriedState | null = null,
): void {
  const state = { ...carried, ...(notSaved === null ? {} : { notice: notSaved }) };
  const told = Object.keys(state).length === 0 ? {} : { state };
  void router.navigate(['/manage', eventId], { replaceUrl: true, ...told });
}

/**
 * Null unless `backToManagement` opened the management page being built. Only a navigation made
 * inside the app counts: a reload, or a move through the history, brings the browser's saved state
 * back, about a save long done. Call it while the page is built, while its navigation is still on.
 */
export function notSavedOnArrival(): OptionsNotSaved | null {
  const navigation = inject(Router).currentNavigation();
  if (navigation?.trigger !== 'imperative' || navigation.previousNavigation === null) return null;
  const notice: unknown = navigation.extras.state?.['notice'];
  return notice === 'votedMeanwhile' || notice === 'optionsOutdated' ? notice : null;
}
