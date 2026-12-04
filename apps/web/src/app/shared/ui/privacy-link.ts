import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * Opens the page in a new tab, so that nothing typed in the form around it is lost. Where it sits
 * and its size are the form's.
 */
@Component({
  selector: 'app-privacy-link',
  imports: [RouterLink, TranslocoPipe],
  styleUrl: './privacy-link.scss',
  template: `<a class="link" routerLink="/privacy" target="_blank">{{
    'shell.privacy' | transloco
  }}</a>`,
})
export class PrivacyLink {}
