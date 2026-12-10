import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen, type TestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { StepPill } from './step-pill';
import styles from './step-pill.scss' with { loader: 'text' };

@Component({
  imports: [StepPill],
  template: `<app-step-pill label="paso 1" [asks]="asks()" [asking]="asking()" />`,
})
class Host {
  readonly asks = signal('Ponle nombre');
  readonly asking = signal(false);
}

describe('StepPill', () => {
  let screen: TestScreen;
  let clock: MotionClock;
  let fixture: ComponentFixture<Host>;
  let pill: HTMLElement;

  beforeEach(() => {
    screen = installTestScreen();
    clock = installMotionClock();
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    pill = (fixture.nativeElement as HTMLElement).querySelector('app-step-pill')!;
    // As wide as what it reads, at 10 px a letter, and 2 px more a letter in bold.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      const letters = this.textContent.length;
      const own = letters * (pill.classList.contains('asking') ? 12 : 10);
      return this.style.width === '' ? own : parseFloat(this.style.width);
    });
  });

  afterEach(async () => {
    fixture.destroy();
    vi.restoreAllMocks();
    await ready();
    clock.uninstall();
  });

  function text(): HTMLElement {
    return pill.querySelector('.text')!;
  }

  /** Once what plays its turns has loaded. */
  async function ready(): Promise<void> {
    await vi.dynamicImportSettled();
  }

  function ask(asking: boolean): void {
    fixture.componentInstance.asking.set(asking);
    fixture.detectChanges();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it("reads the step's number", () => {
    expect(text().textContent).toBe('paso 1');
    expect(pill.classList.contains('asking')).toBe(false);
  });

  it('turns into what the step asks for and back, letter by letter', async () => {
    await ready();

    ask(true);
    expect(pill.classList.contains('asking')).toBe(true);
    expect(text().textContent).not.toBe('Ponle nombre');
    clock.advance(350);
    expect(text().textContent).not.toBe('Ponle nombre');
    clock.advance(350);
    expect(text().textContent).toBe('Ponle nombre');

    ask(false);
    expect(pill.classList.contains('asking')).toBe(false);
    expect(text().textContent).toBe('Ponle nombre');
    clock.advance(700);
    expect(text().textContent).toBe('paso 1');
  });

  it("goes from one text's width to the other's, then has its own again", async () => {
    await ready();

    ask(true);
    expect(text().style.width).toBe('60px');
    clock.advance(350);
    expect(text().style.width).toBe('102px');
    clock.advance(350);
    expect(text().style.width).toBe('');
  });

  it('turns back from where it is when its turn ends before it has read it all', async () => {
    await ready();
    ask(true);
    clock.advance(350);

    ask(false);
    expect(text().style.width).toBe('102px');
    clock.advance(700);

    expect(text().textContent).toBe('paso 1');
    expect(text().style.width).toBe('');
  });

  it('does not turn again into what it reads already', async () => {
    await ready();

    fixture.componentInstance.asks.set('Ponle título');
    fixture.detectChanges();

    expect(text().textContent).toBe('paso 1');
    expect(text().style.width).toBe('');
  });

  it('changes at once until what plays its turns has loaded', () => {
    ask(true);

    expect(text().textContent).toBe('Ponle nombre');
    expect(text().style.width).toBe('');
  });

  it('changes at once with less motion', async () => {
    await ready();
    screen.set('(prefers-reduced-motion: reduce)', true);

    ask(true);

    expect(text().textContent).toBe('Ponle nombre');
    expect(text().style.width).toBe('');
  });

  it('stops turning when it goes', async () => {
    await ready();
    const left = text();
    ask(true);
    clock.advance(100);
    const then = left.textContent;

    fixture.destroy();
    clock.advance(700);

    expect(left.textContent).toBe(then);
  });
});
