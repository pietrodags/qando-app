import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { installIntersectionObserver } from '../../../test/intersection-observer';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Entrance } from './entrance';
import { Letters } from './letters';
import styles from './letters.scss' with { loader: 'text' };

@Component({
  imports: [Entrance, Letters],
  template: `
    <h1 class="outside"><app-letters move="spring" [text]="text()" /></h1>
    <section appEntrance>
      <h1 class="title"><app-letters [move]="move()" [text]="text()" [at]="1" /></h1>
    </section>
  `,
})
class Page {
  readonly text = signal('¿Cuándo quedamos?');
  readonly move = signal<'spring' | 'type'>('spring');
}

describe('Letters', () => {
  let clock: MotionClock;
  let screen: ReturnType<typeof installIntersectionObserver>;
  let fixture: ComponentFixture<Page>;

  beforeEach(() => {
    installTestScreen();
    screen = installIntersectionObserver();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
    screen.uninstall();
  });

  async function open(move: 'spring' | 'type' = 'spring'): Promise<void> {
    fixture = TestBed.createComponent(Page);
    fixture.componentInstance.move.set(move);
    await fixture.whenStable();
  }

  function find(selector: string): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector)!;
  }

  function letters(): HTMLElement[] {
    return [...find('.title').querySelectorAll<HTMLElement>('.letter')];
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('reads as the whole text, cut into letters that keep the words together', async () => {
    await open();

    expect(find('.title .visually-hidden').textContent).toBe('¿Cuándo quedamos?');
    const cut = find('.title [aria-hidden="true"]');
    expect(cut.textContent.trim()).toBe('¿Cuándo quedamos?');
    expect([...cut.querySelectorAll('.word')].map((word) => word.textContent)).toEqual([
      '¿Cuándo',
      'quedamos?',
    ]);
    expect(
      letters()
        .map((letter) => letter.textContent)
        .join(''),
    ).toBe('¿Cuándoquedamos?');
  });

  it('springs them up one after the other, from its moment on', async () => {
    await open();
    screen.see(find('section'));

    clock.advance(900);
    expect(letters()[0]!.style.opacity).toBe('0');
    expect(letters()[0]!.style.transform).toMatch(/translate\(0%, 70%\).*rotate\(8deg\)/);

    clock.advance(200);
    expect(Number(letters()[0]!.style.opacity)).toBeGreaterThan(0);
    expect(letters().at(-1)!.style.opacity).toBe('0');
  });

  it('types them where they are', async () => {
    await open('type');
    screen.see(find('section'));

    clock.advance(1060);

    expect(letters()[0]!.style.opacity).toBe('1');
    expect(letters()[0]!.style.transform).toBe('');
    expect(letters().at(-1)!.style.opacity).toBe('0');
  });

  it('is plain text once they are all there', async () => {
    await open();
    screen.see(find('section'));

    clock.advance(5000);
    await fixture.whenStable();

    expect(letters()).toEqual([]);
    expect(find('.title').textContent.trim()).toBe('¿Cuándo quedamos?');
  });

  it.each([
    ['with less motion', '.title', true],
    ['outside of an entrance', '.outside', false],
  ])('is plain text from the start %s', async (_, selector, lessMotion) => {
    installTestScreen({ '(prefers-reduced-motion: reduce)': lessMotion });

    await open();

    expect(find(`${selector} .letter`)).toBeNull();
    expect(find(selector).textContent.trim()).toBe('¿Cuándo quedamos?');
  });
});
