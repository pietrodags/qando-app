import {
  Component,
  ElementRef,
  Injector,
  type Signal,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Grow, Motion } from './motion';

@Component({
  selector: 'app-ask-first-button',
  imports: [Grow, TranslocoPipe],
  styleUrl: './ask-first-button.scss',
  templateUrl: './ask-first-button.html',
  host: {
    '[class.asking]': 'asking()',
    '(document:keydown.escape)': 'keep()',
    '(document:click)': 'clicked($event)',
  },
})
export class AskFirstButton {
  /** The button's name, for screen readers and, on a trash, for the mouse resting on it. */
  readonly label = input.required<string>();
  /** What the button shows in place of a trash. */
  readonly words = input<string>();
  /** What the button asks in its place once it is pressed. */
  readonly question = input.required<string>();
  readonly confirmed = output();

  private readonly injector = inject(Injector);
  private readonly motion = inject(Motion);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly asks = signal(false);
  protected readonly asking: Signal<boolean> = this.asks.asReadonly();

  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');
  private readonly noButton = viewChild<ElementRef<HTMLButtonElement>>('noButton');

  protected press(): void {
    this.asks.set(true);
    // The page scrolls along with the question as it glides in: the focus would scroll it at once.
    this.focusOnceDrawn(() => this.noButton(), { preventScroll: true });
    afterNextRender(
      {
        read: () => {
          this.motion.reveal(this.host);
        },
      },
      { injector: this.injector },
    );
  }

  protected confirm(): void {
    this.asks.set(false);
    this.focusOnceDrawn(() => this.button());
    this.confirmed.emit();
  }

  protected keep(): void {
    if (!this.asking()) return;
    this.asks.set(false);
    this.focusOnceDrawn(() => this.button());
  }

  /** The focus is not given back: what was pressed elsewhere keeps it. */
  protected clicked(event: Event): void {
    if (!(event.target instanceof Node && this.host.contains(event.target))) this.asks.set(false);
  }

  private focusOnceDrawn(
    find: () => ElementRef<HTMLButtonElement> | undefined,
    options?: FocusOptions,
  ): void {
    afterNextRender(() => find()?.nativeElement.focus(options), { injector: this.injector });
  }
}
