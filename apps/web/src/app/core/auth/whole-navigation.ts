import { DOCUMENT, Service, inject } from '@angular/core';

/**
 * The browser's own: for an address the app's router does not serve (one of the API's, which
 * answers by sending the browser on, or another site's), or to start the app again.
 */
@Service()
export class WholeNavigation {
  private readonly location = inject(DOCUMENT).location;

  open(address: string): void {
    this.location.assign(address);
  }

  replaceWith(address: string): void {
    this.location.replace(address);
  }

  reload(): void {
    this.location.reload();
  }
}
