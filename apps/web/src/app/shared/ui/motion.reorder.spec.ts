import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { ComeAndGo, Motion, Reorder } from './motion';

@Component({
  imports: [ComeAndGo, Reorder],
  styles: 'li { height: 40px; }',
  template: `<p [style.height.px]="above()"></p>
    <ul [appReorder]="rows()">
      @for (row of rows(); track row) {
        <li appComeAndGo>{{ row }}</li>
      }
    </ul>`,
})
class Host {
  readonly above = signal(0);
  readonly rows = signal(['Claude', 'ChatGPT', 'Gemini']);
}

/**
 * jsdom lays nothing out: from here each element is as tall as its inline `height` or its
 * stylesheet's (0 with an inline `display: none`), starts under the elements before it in its parent, and is moved by its
 * `translate`.
 */
function layOut(): void {
  const heightOf = (element: Element): number =>
    (element as HTMLElement).style.display === 'none'
      ? 0
      : parseFloat((element as HTMLElement).style.height) ||
        parseFloat(getComputedStyle(element).height) ||
        0;
  const topOf = (element: Element | null): number => {
    if (!(element instanceof HTMLElement) || element.parentElement === null) return 0;
    const siblings = [...element.parentElement.children];
    const above = siblings
      .slice(0, siblings.indexOf(element))
      .reduce((sum, sibling) => sum + heightOf(sibling), 0);
    const moved = parseFloat(element.style.translate.split(' ')[1] ?? '') || 0;
    return topOf(element.parentElement) + above + moved;
  };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const top = topOf(this);
    const height = heightOf(this);
    return { top, bottom: top + height, height } as DOMRect;
  });
}

describe('Reorder', () => {
  let clock: MotionClock;

  beforeEach(() => {
    // A row that comes or goes is heard through Angular's animations, off in tests by default.
    TestBed.configureTestingModule({ animationsEnabled: true });
    installTestScreen();
    layOut();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
    vi.restoreAllMocks();
  });

  async function render({ loaded = true }: { loaded?: boolean } = {}): Promise<
    ComponentFixture<Host>
  > {
    if (loaded) await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(Host);
    await settled(fixture);
    return fixture;
  }

  async function settled(fixture: ComponentFixture<Host>): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
  }

  async function list(fixture: ComponentFixture<Host>, rows: string[]): Promise<void> {
    fixture.componentInstance.rows.set(rows);
    await settled(fixture);
  }

  function row(fixture: ComponentFixture<Host>, text: string): HTMLElement {
    const found = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('li'),
    ].find((each) => each.textContent.trim() === text);
    if (found === undefined) throw new Error(`No ${text}`);
    return found;
  }

  function drawnAt(fixture: ComponentFixture<Host>, text: string): number {
    return row(fixture, text).getBoundingClientRect().top;
  }

  it('glides each row that changes place from where it was to its new place', async () => {
    const fixture = await render();

    await list(fixture, ['Gemini', 'Claude', 'ChatGPT']);

    expect(drawnAt(fixture, 'Gemini')).toBe(80);
    expect(drawnAt(fixture, 'Claude')).toBe(0);
    clock.advance(200);
    expect(drawnAt(fixture, 'Gemini')).toBeGreaterThan(0);
    expect(drawnAt(fixture, 'Gemini')).toBeLessThan(80);
    expect(drawnAt(fixture, 'Claude')).toBeGreaterThan(0);
    expect(drawnAt(fixture, 'Claude')).toBeLessThan(40);
    clock.advance(200);
    expect(
      ['Gemini', 'Claude', 'ChatGPT'].map((text) => row(fixture, text).style.translate),
    ).toEqual(['', '', '']);
    expect(drawnAt(fixture, 'Gemini')).toBe(0);
  });

  it('leaves where it is a row whose place does not change', async () => {
    const fixture = await render();

    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);

    expect(row(fixture, 'Gemini').style.translate).toBe('');
    expect(drawnAt(fixture, 'ChatGPT')).toBe(40);
  });

  it('draws a row that moves up over the rows it passes, within the list', async () => {
    const fixture = await render();

    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);

    expect(Number(row(fixture, 'ChatGPT').style.zIndex)).toBeGreaterThan(
      Number(row(fixture, 'Claude').style.zIndex),
    );
    expect((fixture.nativeElement as HTMLElement).querySelector('ul')?.getAttribute('style')).toBe(
      'isolation: isolate;',
    );
    clock.advance(400);
    expect(row(fixture, 'ChatGPT').style.zIndex).toBe('');
  });

  it('draws the row that moves up the furthest over the others that do', async () => {
    const fixture = await render();
    await list(fixture, ['Claude', 'ChatGPT', 'Gemini', 'Mistral']);
    clock.advance(400);

    await list(fixture, ['Gemini', 'Claude', 'Mistral', 'ChatGPT']);

    expect(Number(row(fixture, 'Gemini').style.zIndex)).toBeGreaterThan(
      Number(row(fixture, 'Mistral').style.zIndex),
    );
    expect(Number(row(fixture, 'Mistral').style.zIndex)).toBeGreaterThan(0);
  });

  it('glides on from where a row is drawn when the list changes again as it glides', async () => {
    const fixture = await render();
    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);
    clock.advance(200);
    const at = drawnAt(fixture, 'ChatGPT');

    await list(fixture, ['Claude', 'ChatGPT', 'Gemini']);

    expect(drawnAt(fixture, 'ChatGPT')).toBeCloseTo(at);
    clock.advance(400);
    expect(drawnAt(fixture, 'ChatGPT')).toBe(40);
    expect(row(fixture, 'ChatGPT').style.translate).toBe('');
  });

  it('leaves a row whose place in the list stays where it is as the list moves', async () => {
    const fixture = await render();

    fixture.componentInstance.above.set(30);
    await list(fixture, ['Claude', 'ChatGPT', 'Gemini', 'Mistral']);

    expect(row(fixture, 'Claude').style.translate).toBe('');
    expect(drawnAt(fixture, 'Claude')).toBe(30);
  });

  it('leaves the rows after a row that comes to follow it as it unfolds', async () => {
    const fixture = await render();

    await list(fixture, ['Claude', 'Mistral', 'ChatGPT', 'Gemini']);

    expect(row(fixture, 'Mistral').style.height).toBe('0px');
    expect(row(fixture, 'ChatGPT').style.translate).toBe('');
    expect(row(fixture, 'Gemini').style.translate).toBe('');
  });

  it('leaves the rows after a row that goes to follow it as it folds', async () => {
    const fixture = await render();

    await list(fixture, ['Claude', 'Gemini']);

    expect(row(fixture, 'ChatGPT').inert).toBe(true);
    expect(row(fixture, 'Gemini').style.translate).toBe('');
  });

  it('glides a row that goes from where it was when a row moves in before it', async () => {
    const fixture = await render();
    await list(fixture, ['Claude', 'ChatGPT', 'Gemini', 'Mistral']);
    clock.advance(400);

    await list(fixture, ['Mistral', 'Claude', 'Gemini']);

    expect(row(fixture, 'ChatGPT').inert).toBe(true);
    expect(drawnAt(fixture, 'ChatGPT')).toBe(40);
  });

  it('glides a row from where it was to its new place, whatever folds in between', async () => {
    const fixture = await render();
    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);
    clock.advance(400);

    await list(fixture, ['Gemini', 'ChatGPT']);

    const drawn = Array.from({ length: 30 }, () => {
      clock.advance(16);
      return drawnAt(fixture, 'ChatGPT');
    });
    expect(drawn.every((at, frame) => at >= (drawn[frame - 1] ?? 0))).toBe(true);
    expect(Math.max(...drawn)).toBe(40);
  });

  it('moves the rows to their new places at once while nothing moves', async () => {
    const fixture = await render({ loaded: false });

    await list(fixture, ['Gemini', 'Claude', 'ChatGPT']);

    expect(drawnAt(fixture, 'Gemini')).toBe(0);
    expect(row(fixture, 'Gemini').style.translate).toBe('');
  });
});
