import type { ElementRef } from '@angular/core';
import { Component, forwardRef, inject, signal, viewChild } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { type Actor, Demo } from './demo-card';

const TYPE_MS = 60;
const READ_MS = 850;
const RUB_MS = 22;

/** The wizard's first step: one event's title after another is typed and rubbed out. */
@Component({
  selector: 'app-details-demo',
  imports: [TranslocoPipe],
  styleUrl: './details-demo.scss',
  template: `
    <p class="question">{{ 'create.details.titleLabel' | transloco }}</p>
    <div #field class="field" [class.focused]="focused()">
      <span class="typed">{{ title() }}</span>
      <span class="caret"></span>
    </div>
  `,
  providers: [{ provide: Demo, useExisting: forwardRef(() => DetailsDemo) }],
})
export class DetailsDemo extends Demo {
  private readonly titles =
    inject(TranslocoService).translateObject<string[]>('landing.tour.titles');
  private readonly field = viewChild.required<ElementRef<HTMLElement>>('field');
  protected readonly title = signal<string>(this.titles[0] ?? '');
  protected readonly focused = signal<boolean>(false);

  override reset(): void {
    this.title.set(this.titles[0] ?? '');
    this.focused.set(false);
  }

  override async play(actor: Actor): Promise<void> {
    // Not on the title, which grows from the field's middle.
    await actor.click(this.field().nativeElement, { x: 0.9, y: 0.6 });
    this.focused.set(true);
    for (let index = 1; ; index = (index + 1) % this.titles.length) {
      while (this.title() !== '') {
        this.title.update((title) => title.slice(0, -1));
        await actor.wait(RUB_MS);
      }
      await actor.type(
        this.titles[index] ?? '',
        (soFar) => {
          this.title.set(soFar);
        },
        TYPE_MS,
      );
      await actor.wait(READ_MS);
    }
  }
}
