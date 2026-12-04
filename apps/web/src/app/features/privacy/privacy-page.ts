import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Arrival } from '../../shared/ui/arrival';

@Component({
  selector: 'app-privacy-page',
  imports: [Arrival, TranslocoPipe],
  templateUrl: './privacy-page.html',
  styleUrl: './privacy-page.scss',
})
export class PrivacyPage {}
