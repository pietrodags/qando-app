import {
  Component,
  Directive,
  Injector,
  type Type,
  type WritableSignal,
  afterNextRender,
  input,
  signal,
} from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type TestScreen, installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { installScrollingPage, removeScrollingPage } from '../../../test/scrolling-page';
import { ComeAndGo, Motion, Reorder, Unfold } from './motion';

// Angular writes an element's host bindings after it has told `Reorder` of the same change.
@Directive({ selector: '[appTall]', host: { '[style.height.px]': 'appTall()' } })
class Tall {
  readonly appTall = input.required<number>();
}

@Component({
  imports: [ComeAndGo, Reorder, Tall],
  styles: 'li { height: 40px; }',
  template: `<p [appTall]="above()"></p>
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

@Component({
  imports: [Reorder, Unfold],
  styles: 'span { display: block; height: 40px; } div { height: 30px; }',
  template: `<ul [appReorder]="rows()">
    @for (row of rows(); track row) {
      <li>
        <span>{{ row }}</span>
        <div *appUnfold="row === opened()">Ada, Grace</div>
      </li>
    }
  </ul>`,
})
class Names {
  readonly rows = signal(['Claude', 'ChatGPT', 'Gemini']);
  readonly opened = signal<string | null>(null);
}

@Component({
  imports: [Reorder, Unfold],
  styles: 'span { display: block; height: 40px; } div { height: 30px; } div.two { height: 60px; }',
  template: `<ul [appReorder]="rows()">
    @for (row of rows(); track row) {
      <li>
        <span>{{ row }}</span>
        <div *appUnfold="row === opened() && names(); let shown" [class.two]="shown.length > 1">
          {{ shown.join(', ') }}
        </div>
      </li>
    }
  </ul>`,
})
class Voters {
  readonly rows = signal(['Claude', 'ChatGPT', 'Gemini']);
  readonly opened = signal<string | null>(null);
  readonly names = signal(['Ada']);
}

@Component({
  imports: [Reorder, Unfold],
  styles: 'span { display: block; height: 40px; } div { height: 30px; }',
  template: `<ul [appReorder]="rows()">
      @for (row of rows(); track row) {
        <li>
          <span>{{ row }}</span>
        </li>
      }
    </ul>
    <ol [appReorder]="others">
      <li>
        <span>Mistral</span>
        <div *appUnfold="opened()">Ada</div>
      </li>
    </ol>`,
})
class Lists {
  readonly rows = signal(['Claude', 'ChatGPT', 'Gemini']);
  readonly others = ['Mistral'];
  readonly opened = signal(false);
}

interface Rows {
  readonly rows: WritableSignal<string[]>;
}

// jsdom lays nothing out.
function heightOf(element: Element): number {
  const { style } = element as HTMLElement;
  if (style.display === 'none') return 0;
  const inline = parseFloat(style.height);
  if (!Number.isNaN(inline)) return inline;
  const own = parseFloat(getComputedStyle(element).height);
  if (!Number.isNaN(own)) return own;
  return [...element.children].reduce((sum, child) => sum + heightOf(child), 0);
}

function layOut(read: () => void = () => undefined): void {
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
    read();
    const top = topOf(this);
    const height = heightOf(this);
    return { top, bottom: top + height, height } as DOMRect;
  });
}

describe('Reorder', () => {
  let clock: MotionClock;
  let screen: TestScreen;

  beforeEach(() => {
    // A row that comes or goes is heard through Angular's animations, off in tests by default.
    TestBed.configureTestingModule({ animationsEnabled: true });
    screen = installTestScreen();
    layOut();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
    vi.restoreAllMocks();
  });

  async function render<T>(
    component: Type<T>,
    { loaded = true }: { loaded?: boolean } = {},
  ): Promise<ComponentFixture<T>> {
    if (loaded) await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(component);
    await settled(fixture);
    return fixture;
  }

  async function settled(fixture: ComponentFixture<unknown>): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
  }

  async function list(fixture: ComponentFixture<Rows>, rows: string[]): Promise<void> {
    fixture.componentInstance.rows.set(rows);
    await settled(fixture);
  }

  function row(fixture: ComponentFixture<unknown>, text: string): HTMLElement {
    const found = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('li'),
    ].find((each) => (each.querySelector('span') ?? each).textContent.trim() === text);
    if (found === undefined) throw new Error(`No ${text}`);
    return found;
  }

  function drawnAt(fixture: ComponentFixture<unknown>, text: string): number {
    return row(fixture, text).getBoundingClientRect().top;
  }

  function frames(fixture: ComponentFixture<unknown>, text: string, count: number): number[] {
    return Array.from({ length: count }, () => {
      clock.advance(16);
      return drawnAt(fixture, text);
    });
  }

  function steepest(drawn: number[]): number {
    return Math.max(...drawn.slice(1).map((at, frame) => Math.abs(at - (drawn[frame] ?? at))));
  }

  it('glides each row that changes place from where it was to its new place', async () => {
    const fixture = await render(Host);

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
    const fixture = await render(Host);

    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);

    expect(row(fixture, 'Gemini').style.translate).toBe('');
    expect(drawnAt(fixture, 'ChatGPT')).toBe(40);
  });

  it('draws a row that moves up over the rows it passes, within the list', async () => {
    const fixture = await render(Host);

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
    const fixture = await render(Host);
    await list(fixture, ['Claude', 'ChatGPT', 'Gemini', 'Mistral']);
    clock.advance(400);

    await list(fixture, ['Gemini', 'Claude', 'Mistral', 'ChatGPT']);

    expect(Number(row(fixture, 'Gemini').style.zIndex)).toBeGreaterThan(
      Number(row(fixture, 'Mistral').style.zIndex),
    );
    expect(Number(row(fixture, 'Mistral').style.zIndex)).toBeGreaterThan(0);
  });

  it('glides on from where a row is drawn when the list changes again as it glides', async () => {
    const fixture = await render(Host);
    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);
    clock.advance(200);
    const at = drawnAt(fixture, 'ChatGPT');

    await list(fixture, ['Claude', 'ChatGPT', 'Gemini']);

    expect(drawnAt(fixture, 'ChatGPT')).toBeCloseTo(at);
    clock.advance(250);
    expect(Number(row(fixture, 'Claude').style.zIndex)).toBeGreaterThan(0);
    clock.advance(150);
    expect(drawnAt(fixture, 'ChatGPT')).toBe(40);
    expect(row(fixture, 'ChatGPT').style.translate).toBe('');
  });

  it('glides the rows from where they were drawn when the list changes twice in one render', async () => {
    const fixture = await render(Host);
    const { rows } = fixture.componentInstance;

    rows.set(['Gemini', 'Claude', 'ChatGPT']);
    afterNextRender(
      () => {
        rows.set(['Gemini', 'Mistral', 'ChatGPT', 'Claude']);
      },
      { injector: TestBed.inject(Injector) },
    );
    await settled(fixture);

    expect(['Gemini', 'ChatGPT', 'Claude'].map((text) => drawnAt(fixture, text))).toEqual([
      80, 40, 0,
    ]);
    expect(row(fixture, 'Mistral').style.height).toBe('0px');
    const drawn = [40, ...frames(fixture, 'ChatGPT', 30)];
    expect(steepest(drawn)).toBeLessThan(15);
    expect(drawn.at(-1)).toBe(80);
  });

  it('leaves a row whose place in the list stays where it is as the list moves', async () => {
    const fixture = await render(Host);

    fixture.componentInstance.above.set(30);
    await list(fixture, ['Claude', 'ChatGPT', 'Gemini', 'Mistral']);

    expect(row(fixture, 'Claude').style.translate).toBe('');
    expect(drawnAt(fixture, 'Claude')).toBe(30);
  });

  it('leaves the rows after a row that comes to follow it as it unfolds', async () => {
    const fixture = await render(Host);

    await list(fixture, ['Claude', 'Mistral', 'ChatGPT', 'Gemini']);

    expect(row(fixture, 'Mistral').style.height).toBe('0px');
    expect(row(fixture, 'ChatGPT').style.translate).toBe('');
    expect(row(fixture, 'Gemini').style.translate).toBe('');
  });

  it('leaves the rows after a row that goes to follow it as it folds', async () => {
    const fixture = await render(Host);

    await list(fixture, ['Claude', 'Gemini']);

    expect(row(fixture, 'ChatGPT').inert).toBe(true);
    expect(row(fixture, 'Gemini').style.translate).toBe('');
  });

  it('leaves a row that comes as others move to unfold from nothing', async () => {
    const fixture = await render(Host);

    await list(fixture, ['Gemini', 'Mistral', 'Claude', 'ChatGPT']);

    expect(row(fixture, 'Mistral').style.height).toBe('0px');
  });

  it('glides a row that moves to below a row that comes to where it is once that one has come', async () => {
    const fixture = await render(Host);

    await list(fixture, ['Gemini', 'Mistral', 'Claude', 'ChatGPT']);

    clock.advance(390);
    expect(drawnAt(fixture, 'Claude')).toBeGreaterThan(79);
  });

  it('leaves the page where it is scrolled to as it finds where the rows will be', async () => {
    const fixture = await render(Host);
    const page = installScrollingPage(80);
    onTestFinished(removeScrollingPage);
    const ul = (fixture.nativeElement as HTMLElement).querySelector('ul');
    // A screen 40 px tall, at the bottom of a page that ends with the list.
    layOut(() => {
      page.reaches(() => (ul === null ? 0 : heightOf(ul)) - 40);
    });

    await list(fixture, ['Gemini', 'Claude']);

    expect(page.y()).toBe(80);
  });

  it('glides a row to its place under a block that unfolds above it as the list changes', async () => {
    const fixture = await render(Names);
    fixture.componentInstance.opened.set('Claude');
    await settled(fixture);
    clock.advance(100);

    await list(fixture, ['Claude', 'Gemini', 'ChatGPT']);

    clock.advance(390);
    expect(drawnAt(fixture, 'Gemini')).toBeGreaterThan(69);
  });

  it('glides the rows on to their places when a block above them unfolds as they glide', async () => {
    const fixture = await render(Names);
    await list(fixture, ['Claude', 'Gemini', 'ChatGPT']);
    clock.advance(100);

    fixture.componentInstance.opened.set('Claude');
    await settled(fixture);

    const drawn = [drawnAt(fixture, 'Gemini'), ...frames(fixture, 'Gemini', 30)];
    expect(steepest(drawn)).toBeLessThan(10);
    expect(drawn.at(-1)).toBe(70);
  });

  it('glides the rows on to their places when a block above them folds as they glide', async () => {
    const fixture = await render(Names);
    fixture.componentInstance.opened.set('Claude');
    await settled(fixture);
    clock.advance(400);
    await list(fixture, ['Claude', 'Gemini', 'ChatGPT']);
    clock.advance(50);

    fixture.componentInstance.opened.set(null);
    await settled(fixture);

    const drawn = [drawnAt(fixture, 'Gemini'), ...frames(fixture, 'Gemini', 30)];
    expect(steepest(drawn)).toBeLessThan(10);
    expect(drawn.at(-1)).toBe(40);
  });

  it('glides the rows against a block above them as each frame draws it when it grows as they glide', async () => {
    const fixture = await render(Voters);
    await list(fixture, ['Claude', 'Gemini', 'ChatGPT']);
    clock.advance(50);
    fixture.componentInstance.opened.set('Claude');
    await settled(fixture);
    clock.advance(50);

    fixture.componentInstance.names.set(['Ada', 'Grace']);
    await settled(fixture);

    const block = row(fixture, 'Claude').querySelector('div') as HTMLElement;
    let read: string[] = [];
    layOut(() => {
      read.push(block.style.height);
    });
    const behind = Array.from({ length: 25 }, (_, frame) => {
      read = [];
      clock.advance(16);
      return read.some((height) => height !== block.style.height) ? [frame] : [];
    }).flat();
    expect(behind).toEqual([]);
  });

  it('leaves the rows of a list gliding on when a block unfolds in another list', async () => {
    const fixture = await render(Lists);
    await list(fixture, ['Gemini', 'Claude', 'ChatGPT']);
    clock.advance(100);

    fixture.componentInstance.opened.set(true);
    await settled(fixture);

    clock.advance(300);
    expect(row(fixture, 'Gemini').style.translate).toBe('');
    expect(drawnAt(fixture, 'Gemini')).toBe(0);
  });

  it('glides the rows on with no jump when a row comes among them as they glide', async () => {
    const fixture = await render(Host);
    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);
    clock.advance(100);
    const at = drawnAt(fixture, 'Claude');

    await list(fixture, ['ChatGPT', 'Mistral', 'Gemini', 'Claude']);

    const drawn = [at, drawnAt(fixture, 'Claude'), ...frames(fixture, 'Claude', 30)];
    expect(steepest(drawn)).toBeLessThan(15);
    expect(drawn.at(-1)).toBe(120);
  });

  it('glides a row that goes from where it was when a row moves in before it', async () => {
    const fixture = await render(Host);
    await list(fixture, ['Claude', 'ChatGPT', 'Gemini', 'Mistral']);
    clock.advance(400);

    await list(fixture, ['Mistral', 'Claude', 'Gemini']);

    expect(row(fixture, 'ChatGPT').inert).toBe(true);
    expect(drawnAt(fixture, 'ChatGPT')).toBe(40);
  });

  it('glides a row from where it was to its new place, whatever folds in between', async () => {
    const fixture = await render(Host);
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

  it('glides the rows to their places with no jump when a row that left while it came has gone', async () => {
    const fixture = await render(Host);
    await list(fixture, ['Claude', 'Mistral', 'ChatGPT', 'Gemini']);
    clock.advance(200);
    await list(fixture, ['Claude', 'ChatGPT', 'Gemini']);
    clock.advance(250);
    const at = drawnAt(fixture, 'ChatGPT');

    await list(fixture, ['Gemini', 'Claude', 'ChatGPT']);

    const drawn = [at, drawnAt(fixture, 'ChatGPT'), ...frames(fixture, 'ChatGPT', 30)];
    expect(steepest(drawn)).toBeLessThan(15);
    expect(drawn.at(-1)).toBe(80);
  });

  it('moves the rows to their new places at once when less motion is asked for as they glide', async () => {
    const fixture = await render(Host);
    await list(fixture, ['ChatGPT', 'Claude', 'Gemini']);
    clock.advance(200);

    screen.set('(prefers-reduced-motion: reduce)', true);
    await list(fixture, ['Gemini', 'ChatGPT', 'Claude']);

    const places = (): number[] =>
      ['Gemini', 'ChatGPT', 'Claude'].map((text) => drawnAt(fixture, text));
    expect(places()).toEqual([0, 40, 80]);
    clock.advance(16);
    expect(places()).toEqual([0, 40, 80]);
  });

  it('moves the rows to their new places at once while nothing moves', async () => {
    const fixture = await render(Host, { loaded: false });

    await list(fixture, ['Gemini', 'Claude', 'ChatGPT']);

    expect(drawnAt(fixture, 'Gemini')).toBe(0);
    expect(row(fixture, 'Gemini').style.translate).toBe('');
  });
});
