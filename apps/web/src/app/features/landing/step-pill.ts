import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import type { gsap } from 'gsap';

const TURN_S = 0.7;

/** Reads the step's number; while `asking`, what the step asks for. One turns into the other. */
@Component({
  selector: 'app-step-pill',
  styleUrl: './step-pill.scss',
  template: `<span #text class="text"></span>`,
})
export class StepPill {
  readonly label = input.required<string>();
  readonly asks = input.required<string>();
  readonly asking = input.required<boolean>();

  private readonly pill = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly text = viewChild.required<ElementRef<HTMLElement>>('text');
  private engine: typeof gsap | null = null;

  constructor() {
    afterNextRender(() => {
      this.load().catch(() => {
        // One text still takes the place of the other, at once.
      });
    });
    afterRenderEffect(() => {
      const asking = this.asking();
      this.read(asking ? this.asks() : this.label(), asking);
    });
    inject(DestroyRef).onDestroy(() => {
      this.engine?.killTweensOf(this.text().nativeElement);
    });
  }

  private async load(): Promise<void> {
    const [{ gsap }, { ScrambleTextPlugin }] = await Promise.all([
      import('gsap'),
      import('gsap/ScrambleTextPlugin'),
    ]);
    gsap.registerPlugin(ScrambleTextPlugin);
    this.engine = gsap;
  }

  private read(words: string, asking: boolean): void {
    const text = this.text().nativeElement;
    const { engine } = this;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    engine?.killTweensOf(text);
    const before = text.textContent;
    const from = text.offsetWidth;
    // Its class draws it bolder: what it will read is measured with it.
    this.pill.classList.toggle('asking', asking);
    text.style.width = '';
    text.textContent = words;
    if (engine === null || still) return;
    const to = text.offsetWidth;
    text.textContent = before;
    text.style.width = `${from}px`;
    engine.to(text, {
      width: to,
      duration: TURN_S,
      ease: 'power2.inOut',
      scrambleText: { text: words, chars: 'lowerCase', speed: 0.5 },
      clearProps: 'width',
    });
  }
}
