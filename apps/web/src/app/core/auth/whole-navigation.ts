import { DOCUMENT, Service, inject } from '@angular/core';

/**
 * For an address the app's router does not serve: one of the API's, which answers by sending the
 * browser on, or another site's.
 */
@Service()
export class WholeNavigation {
  private readonly location = inject(DOCUMENT).location;

  /** The browser can go back from it to the page it leaves. */
  open(address: string): void {
    this.location.assign(address);
  }

  replaceWith(address: string): void {
    this.location.replace(address);
  }
}
