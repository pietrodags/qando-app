import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { ComeAndGo, Motion } from './motion';

@Component({
  imports: [ComeAndGo],
  styles: 'li { height: 30px; padding: 4px 0; } li.tall { height: 50px; }',
  template: `@if (shown()) {
    <ul>
      @for (row of rows(); track row) {
        <li appComeAndGo [class.tall]="row === tall()">
          <button type="button">{{ row }}</button>
        </li>
      }
    </ul>
  }`,
})
class Host {
  readonly shown = signal(true);
  readonly rows = signal(['Claude', 'ChatGPT', 'Gemini']);
  readonly tall = signal<string | null>(null);
}

@Component({
  imports: [ComeAndGo],
  styles: 'li { height: 30px; }',
  template: `<ul>
    @for (row of rows(); track row) {
      @if (row === 'Otras') {
        <li appComeAndGo class="heading">{{ row }}</li>
      } @else {
        <li appComeAndGo>{{ row }}</li>
      }
    }
  </ul>`,
})
class Branches {
  readonly rows = signal(['Claude', 'Gemini']);
}

describe('ComeAndGo', () => {
  let clock: MotionClock;

  beforeEach(() => {
    // A row that leaves is held on the page by Angular's leave animations, off in tests by
    // default.
    TestBed.configureTestingModule({ animationsEnabled: true });
    installTestScreen();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
  });

  async function render({ loaded = true }: { loaded?: boolean } = {}): Promise<
    ComponentFixture<Host>
  > {
    if (loaded) await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture;
  }

  function rows(fixture: ComponentFixture<Host>): HTMLElement[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('li')];
  }

  function row(fixture: ComponentFixture<Host>, text: string): HTMLElement | undefined {
    return rows(fixture).find((found) => found.textContent.trim() === text);
  }

  async function come(fixture: ComponentFixture<Host>, text: string): Promise<void> {
    fixture.componentInstance.rows.update((all) => [...all.slice(0, 1), text, ...all.slice(1)]);
    await fixture.whenStable();
  }

  async function leave(fixture: ComponentFixture<Host>, text: string): Promise<void> {
    fixture.componentInstance.rows.update((all) => all.filter((each) => each !== text));
    await fixture.whenStable();
  }

  it('unfolds a row that comes beside rows already there', async () => {
    const fixture = await render();

    await come(fixture, 'Mistral');

    const coming = row(fixture, 'Mistral');
    await vi.waitFor(() => {
      expect(coming?.style.height).toBe('0px');
    });
    clock.advance(200);
    expect(parseFloat(coming?.style.height ?? '')).toBeGreaterThan(0);
    clock.advance(200);
    expect(coming?.getAttribute('style') ?? '').toBe('');
  });

  it('shows at once the rows that come together, with what holds them', async () => {
    const fixture = await render();
    fixture.componentInstance.shown.set(false);
    await fixture.whenStable();
    await vi.waitFor(() => {
      expect(rows(fixture)).toEqual([]);
    });

    fixture.componentInstance.shown.set(true);
    await fixture.whenStable();
    await Promise.resolve();

    expect(rows(fixture).map((found) => found.getAttribute('style') ?? '')).toEqual(['', '', '']);
  });

  it('shows at once a row that comes as every row beside it leaves, which go at once', async () => {
    const fixture = await render();

    fixture.componentInstance.rows.set(['Mistral']);
    await fixture.whenStable();
    await Promise.resolve();

    expect(row(fixture, 'Mistral')?.getAttribute('style') ?? '').toBe('');
    await vi.waitFor(() => {
      expect(rows(fixture).map((each) => each.textContent.trim())).toEqual(['Mistral']);
    });
  });

  it('shows a row that comes at once while nothing moves', async () => {
    const fixture = await render({ loaded: false });

    await come(fixture, 'Mistral');
    await Promise.resolve();

    expect(row(fixture, 'Mistral')?.getAttribute('style') ?? '').toBe('');
  });

  it('leaves as it is a row that a list moves as another row leaves', async () => {
    const fixture = await render();

    fixture.componentInstance.rows.set(['Gemini', 'Claude']);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));

    expect(row(fixture, 'Claude')?.getAttribute('style') ?? '').toBe('');
  });

  it('folds a row that leaves before it goes, out of reach meanwhile', async () => {
    const fixture = await render();
    const going = row(fixture, 'ChatGPT');

    await leave(fixture, 'ChatGPT');

    expect(going?.isConnected).toBe(true);
    expect(going?.inert).toBe(true);
    clock.advance(200);
    expect(parseFloat(going?.style.height ?? '')).toBeGreaterThan(0);
    expect(parseFloat(going?.style.height ?? '')).toBeLessThan(30);
    clock.advance(200);
    await vi.waitFor(() => {
      expect(going?.isConnected).toBe(false);
    });
    expect(rows(fixture).map((found) => found.textContent.trim())).toEqual(['Claude', 'Gemini']);
  });

  it('shows nothing of a row that has folded while Angular has yet to take it away', async () => {
    const fixture = await render();
    const going = row(fixture, 'ChatGPT');

    await leave(fixture, 'ChatGPT');
    clock.advance(400);

    expect(going?.isConnected === false || going?.style.display === 'none').toBe(true);
  });

  function heights(element: HTMLElement | undefined, frames: number): number[] {
    return Array.from({ length: frames }, () => {
      clock.advance(16);
      const shown = element?.isConnected === true && element.style.display !== 'none';
      return shown ? parseFloat(element.style.height) : 0;
    });
  }

  it('folds a row that leaves while it comes from where it is drawn, as long as it had come', async () => {
    const fixture = await render();
    await come(fixture, 'Mistral');
    clock.advance(200);
    const coming = row(fixture, 'Mistral');
    const drawn = parseFloat(coming?.style.height ?? '');

    await leave(fixture, 'Mistral');

    const folding = [parseFloat(coming?.style.height ?? ''), ...heights(coming, 16)];
    expect(folding[0]).toBeCloseTo(drawn);
    expect(folding.every((height, frame) => height <= (folding[frame - 1] ?? drawn))).toBe(true);
    expect(folding.at(-1)).toBe(0);
  });

  it('takes away at once a row that leaves before it has started to come, leaving nothing of it', async () => {
    const fixture = await render();
    const list = (fixture.nativeElement as HTMLElement).querySelector('ul');
    const nodes = list?.childNodes.length ?? 0;
    await come(fixture, 'Mistral');

    await leave(fixture, 'Mistral');
    clock.advance(16);

    await vi.waitFor(() => {
      expect(list?.childNodes.length).toBe(nodes);
    });
  });

  it('folds a row that has come from its height as it leaves', async () => {
    const fixture = await render();
    await come(fixture, 'Mistral');
    clock.advance(400);
    fixture.componentInstance.tall.set('Mistral');
    await fixture.whenStable();
    const going = row(fixture, 'Mistral');

    await leave(fixture, 'Mistral');

    expect(heights(going, 1)[0]).toBeGreaterThan(45);
  });

  it('folds a row that leaves when a row that moves is put right after it', async () => {
    const fixture = await render();
    const going = row(fixture, 'Claude');
    await leave(fixture, 'Claude');
    clock.advance(100);

    fixture.componentInstance.rows.set(['Gemini', 'ChatGPT']);
    await fixture.whenStable();
    await Promise.resolve();

    expect(going?.isConnected).toBe(true);
    expect(parseFloat(going?.style.height ?? '')).toBeGreaterThan(0);
  });

  it('folds a row that leaves when a row that comes is put right after it', async () => {
    const fixture = await render();
    const going = row(fixture, 'Claude');
    await leave(fixture, 'Claude');
    clock.advance(100);

    fixture.componentInstance.rows.set(['Mistral', 'ChatGPT', 'Gemini']);
    await fixture.whenStable();
    await Promise.resolve();

    expect(going?.isConnected).toBe(true);
    expect(parseFloat(going?.style.height ?? '')).toBeGreaterThan(0);
  });

  it('folds a row that leaves when an animation in it ends', async () => {
    const fixture = await render();
    const going = row(fixture, 'ChatGPT');
    await leave(fixture, 'ChatGPT');
    clock.advance(100);

    going?.querySelector('button')?.dispatchEvent(new Event('animationend', { bubbles: true }));
    going?.dispatchEvent(new Event('animationend'));
    await new Promise((resolve) => setTimeout(resolve));

    expect(going?.isConnected).toBe(true);
  });

  it('leaves nothing of a row in its list once it has folded', async () => {
    const fixture = await render();
    const list = (fixture.nativeElement as HTMLElement).querySelector('ul');
    const nodes = list?.childNodes.length ?? 0;

    await leave(fixture, 'ChatGPT');
    clock.advance(400);

    await vi.waitFor(() => {
      expect(list?.childNodes.length).toBe(nodes - 1);
    });
  });

  it('leaves nothing of a row in a branch of the list once it has folded', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(Branches);
    await fixture.whenStable();
    const list = (fixture.nativeElement as HTMLElement).querySelector('ul');
    const nodes = list?.childNodes.length ?? 0;
    fixture.componentInstance.rows.set(['Claude', 'ChatGPT', 'Gemini']);
    await fixture.whenStable();
    clock.advance(400);

    fixture.componentInstance.rows.set(['Claude', 'Gemini']);
    await fixture.whenStable();
    await Promise.resolve();
    clock.advance(400);

    await vi.waitFor(() => {
      expect(list?.childNodes.length).toBe(nodes);
    });
  });

  it('takes the focus out of a row that leaves', async () => {
    const fixture = await render();
    row(fixture, 'ChatGPT')?.querySelector('button')?.focus();

    await leave(fixture, 'ChatGPT');

    expect(document.activeElement).toBe(document.body);
  });

  it('takes a row away at once while nothing moves', async () => {
    const fixture = await render({ loaded: false });

    await leave(fixture, 'ChatGPT');

    await vi.waitFor(() => {
      expect(row(fixture, 'ChatGPT')).toBeUndefined();
    });
  });

  it('takes the rows away at once with what holds them', async () => {
    const fixture = await render();

    fixture.componentInstance.shown.set(false);
    await fixture.whenStable();

    await vi.waitFor(() => {
      expect(rows(fixture)).toEqual([]);
    });
  });
});
