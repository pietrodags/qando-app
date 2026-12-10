import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { gsap } from 'gsap';
import { ScrambleTextPlugin } from 'gsap/ScrambleTextPlugin';
import { lessMotion } from './less-motion';

gsap.registerPlugin(ScrambleTextPlugin);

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

  constructor() {
    afterRenderEffect(() => {
      const asking = this.asking();
      this.read(asking ? this.asks() : this.label(), asking);
    });
    inject(DestroyRef).onDestroy(() => {
      gsap.killTweensOf(this.text().nativeElement);
    });
  }

  private read(words: string, asking: boolean): void {
    const text = this.text().nativeElement;
    gsap.killTweensOf(text);
    const before = text.textContent;
    const from = text.offsetWidth;
    // Its class draws it bolder: what it will read is measured with it.
    this.pill.classList.toggle('asking', asking);
    text.style.width = '';
    text.textContent = words;
    if (before === '' || lessMotion()) return;
    const to = text.offsetWidth;
    text.textContent = before;
    text.style.width = `${from}px`;
    gsap.to(text, {
      width: to,
      duration: TURN_S,
      ease: 'power2.inOut',
      scrambleText: { text: words, chars: 'lowerCase', speed: 0.5 },
      clearProps: 'width',
    });
  }
}
