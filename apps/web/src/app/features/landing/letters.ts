import type { ElementRef } from '@angular/core';
import { Component, computed, inject, input, signal, viewChildren } from '@angular/core';
import { Entrance } from './entrance';

const MOVES = {
  spring: {
    from: { yPercent: 70, rotation: 8 },
    to: { yPercent: 0, rotation: 0, duration: 0.7, ease: 'back.out(1.7)', stagger: 0.03 },
  },
  type: { from: {}, to: { duration: 0.05, stagger: 0.012 } },
};

/** A text that comes in letter by letter with its `Entrance`; with none, it is simply there. */
@Component({
  selector: 'app-letters',
  styleUrl: './letters.scss',
  template: `
    @if (apart()) {
      <span class="visually-hidden">{{ text() }}</span>
      <span aria-hidden="true">
        @for (word of words(); track $index) {
          <span class="word">
            @for (letter of word; track $index) {
              <span #letter class="letter">{{ letter }}</span>
            }</span
          >&ngsp;
        }
      </span>
    } @else {
      {{ text() }}
    }
  `,
})
export class Letters {
  readonly text = input.required<string>();
  readonly move = input.required<keyof typeof MOVES>();
  /** Its first letter's moment, in seconds from the start of the entrance. */
  readonly at = input<number>(0);

  private readonly letters = viewChildren<ElementRef<HTMLElement>>('letter');
  protected readonly apart = signal<boolean>(false);
  protected readonly words = computed<string[][]>(() =>
    this.text()
      .split(' ')
      .map((word) => Array.from(word)),
  );

  constructor() {
    const joined = inject(Entrance, { optional: true })?.join((timeline) => {
      const { from, to } = MOVES[this.move()];
      timeline.fromTo(
        this.letters().map(({ nativeElement }) => nativeElement),
        { opacity: 0, ...from },
        {
          opacity: 1,
          ...to,
          onComplete: () => {
            this.apart.set(false);
          },
        },
        this.at(),
      );
    });
    if (joined) this.apart.set(true);
  }
}
