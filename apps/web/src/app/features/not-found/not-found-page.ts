import { Component } from '@angular/core';
import { NotFoundCard } from '../../shared/ui/not-found-card';

@Component({
  selector: 'app-not-found-page',
  imports: [NotFoundCard],
  styleUrl: './not-found-page.scss',
  template: `
    <main class="page">
      <app-not-found-card />
    </main>
  `,
})
export class NotFoundPage {}
