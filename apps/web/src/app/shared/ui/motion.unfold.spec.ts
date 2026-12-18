import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { ComeAndGo, Motion, type MotionCurve, Unfold } from './motion';

const REDUCED = '(prefers-reduced-motion: reduce)';

@Component({
  imports: [Unfold],
  styles:
    '.block { height: 30px; margin: 16px 0 8px; padding: 4px 0 2px; border: 0 solid; border-width: 1px 0 3px; }',
  template: `<p>Antes</p>
    <div class="block" *appUnfold="open()"><span>Dentro</span></div>
    <p>Después</p>`,
})
class Host {
  readonly open = signal(false);
}

@Component({
  imports: [ComeAndGo, Unfold],
  styles: '.block { height: 30px; }',
  template: `<div class="block" *appUnfold="open()">
    @for (row of rows; track row) {
      <p appComeAndGo>{{ row }}</p>
    }
  </div>`,
})
class HostOfLeaving {
  readonly open = signal(true);
  readonly rows = ['Luis'];
}

@Component({
  imports: [Unfold],
  styles: '.block { height: 30px; } .block.taller { height: 90px; }',
  template: `<div class="block" [class.taller]="taller()" *appUnfold="open()">Dentro</div>`,
})
class HostOfGrowing {
  readonly open = signal(false);
  readonly taller = signal(false);
}

describe('Unfold of what Angular animates as it leaves', () => {
  let clock: MotionClock;

  beforeEach(() => {
    TestBed.configureTestingModule({ animationsEnabled: true });
    installTestScreen();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
  });

  it('shows nothing of the folded element while Angular has yet to take it away', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(HostOfLeaving);
    await fixture.whenStable();
    const block = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.block');

    fixture.componentInstance.open.set(false);
    await fixture.whenStable();
    clock.advance(400);

    expect(block?.isConnected === true ? getComputedStyle(block).display : 'none').toBe('none');
    await vi.waitFor(() => {
      expect(block?.isConnected).toBe(false);
    });
  });
});

describe('Unfold', () => {
  let clock: MotionClock;

  beforeEach(() => {
    installTestScreen();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
  });

  async function render(
    open: boolean,
    { loaded = true }: { loaded?: boolean } = {},
  ): Promise<ComponentFixture<Host>> {
    if (loaded) await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.open.set(open);
    await fixture.whenStable();
    return fixture;
  }

  async function turn(fixture: ComponentFixture<Host>, open: boolean): Promise<void> {
    fixture.componentInstance.open.set(open);
    await fixture.whenStable();
  }

  function block(fixture: ComponentFixture<Host>): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('.block');
  }

  function shown(fixture: ComponentFixture<Host>): HTMLElement {
    const found = block(fixture);
    if (found === null) throw new Error('The block is not on the page');
    return found;
  }

  function written(element: HTMLElement): Record<string, string> {
    const style = element.style;
    return Object.fromEntries(
      Array.from({ length: style.length }, (_, index) => {
        const name = style.item(index);
        return [name, style.getPropertyValue(name)];
      }),
    );
  }

  it('shows the element at once, with nothing written on it, when the page first draws it open', async () => {
    const fixture = await render(true);

    expect(shown(fixture).textContent).toBe('Dentro');
    expect(written(shown(fixture))).toEqual({});
  });

  it('leaves the element out while closed, in its place among the others', async () => {
    const fixture = await render(false);

    expect(block(fixture)).toBeNull();

    await turn(fixture, true);
    clock.advance(400);

    const texts = Array.from((fixture.nativeElement as HTMLElement).children, (child) =>
      child.textContent.trim(),
    );
    expect(texts).toEqual(['Antes', 'Dentro', 'Después']);
  });

  it('unfolds the element that comes, from no height, no room around it and no opacity', async () => {
    const fixture = await render(false);

    await turn(fixture, true);

    expect(written(shown(fixture))).toEqual({
      height: '0px',
      opacity: '0',
      'margin-top': '0px',
      'margin-bottom': '0px',
      'padding-top': '0px',
      'padding-bottom': '0px',
      'border-top-width': '0px',
      'border-bottom-width': '0px',
      'overflow-y': 'clip',
    });
  });

  it('grows the room around the element and its borders to those its styles give it', async () => {
    const fixture = await render(false);
    await turn(fixture, true);

    clock.advance(399);

    const style = written(shown(fixture));
    expect(parseFloat(style['margin-top'] ?? '')).toBeCloseTo(16, 0);
    expect(parseFloat(style['margin-bottom'] ?? '')).toBeCloseTo(8, 0);
    expect(parseFloat(style['padding-top'] ?? '')).toBeCloseTo(4, 0);
    expect(parseFloat(style['padding-bottom'] ?? '')).toBeCloseTo(2, 0);
    expect(parseFloat(style['border-top-width'] ?? '')).toBeCloseTo(1, 0);
    expect(parseFloat(style['border-bottom-width'] ?? '')).toBeCloseTo(3, 0);
  });

  it('grows the element to the height its styles give it, its padding inside it', async () => {
    const fixture = await render(false);
    await turn(fixture, true);

    clock.advance(399);

    expect(parseFloat(written(shown(fixture))['height'] ?? '')).toBeCloseTo(30, 0);
  });

  it('ends unfolded in 0.4 s, giving the element its own styles back', async () => {
    const fixture = await render(false);
    await turn(fixture, true);

    clock.advance(390);
    expect(written(shown(fixture))['overflow-y']).toBe('clip');

    clock.advance(10);
    expect(written(shown(fixture))).toEqual({});
  });

  it('folds from its height as it is now when what it holds has grown since it unfolded', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(HostOfGrowing);
    const { open, taller } = fixture.componentInstance;
    await fixture.whenStable();
    open.set(true);
    await fixture.whenStable();
    clock.advance(400);
    taller.set(true);
    await fixture.whenStable();

    open.set(false);
    await fixture.whenStable();
    clock.advance(16);

    const folding = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.block');
    expect(Number.parseFloat(folding?.style.height ?? '')).toBeGreaterThan(80);
  });

  it.each<[MotionCurve, number]>([
    ['smooth', 0.875],
    ['subtle', 0.979],
    ['bouncy', 1.049],
  ])('follows the %s curve', async (curve, halfway) => {
    TestBed.inject(Motion).curve.set(curve);
    const fixture = await render(false);
    await turn(fixture, true);

    clock.advance(200);

    expect(Number(shown(fixture).style.opacity)).toBeCloseTo(halfway, 3);
  });

  it('follows the smooth curve until another is chosen', async () => {
    const fixture = await render(false);
    await turn(fixture, true);

    clock.advance(200);

    expect(Number(shown(fixture).style.opacity)).toBeCloseTo(0.875, 3);
  });

  it('folds the element that goes, keeping it on the page until it has folded', async () => {
    const fixture = await render(true);

    await turn(fixture, false);
    const folding = shown(fixture);
    clock.advance(200);

    expect(block(fixture)).toBe(folding);
    expect(Number(folding.style.opacity)).toBeLessThan(1);
    expect(folding.style.overflowY).toBe('clip');

    clock.advance(200);
    expect(block(fixture)).toBeNull();
  });

  it('folds from where it is when closed while it unfolds, and then takes it away', async () => {
    const fixture = await render(false);
    await turn(fixture, true);
    clock.advance(100);
    const opacity = Number(shown(fixture).style.opacity);

    await turn(fixture, false);
    clock.advance(20);

    expect(Number(shown(fixture).style.opacity)).toBeLessThan(opacity);
    expect(Number(shown(fixture).style.opacity)).toBeGreaterThan(0);

    clock.advance(80);
    expect(block(fixture)).toBeNull();
  });

  it('keeps the element out of reach while it folds, the one that comes back within reach', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    clock.advance(200);

    expect(shown(fixture).inert).toBe(true);
    await turn(fixture, true);
    expect(shown(fixture).inert).toBe(false);
  });

  it('puts a new element in place of the one that folds when opened again, as it would come anew', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    const folding = shown(fixture);
    clock.advance(200);

    await turn(fixture, true);

    expect(shown(fixture)).not.toBe(folding);
    expect(folding.isConnected).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.block')).toHaveLength(1);
  });

  it('unfolds the new element from as far as the one that went had folded', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    const folding = shown(fixture);
    clock.advance(200);
    const { height, opacity } = folding.style;

    await turn(fixture, true);

    expect(shown(fixture).style.height).toBe(height);
    expect(shown(fixture).style.opacity).toBe(opacity);
    clock.advance(400);
    expect(written(shown(fixture))).toEqual({});
  });

  it('folds again what was opened again while it folded', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    clock.advance(200);
    await turn(fixture, true);
    clock.advance(400);

    await turn(fixture, false);
    clock.advance(400);

    expect(block(fixture)).toBeNull();
  });

  it('unfolds again what came back after it had gone', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    clock.advance(400);

    await turn(fixture, true);

    expect(shown(fixture).style.height).toBe('0px');
    clock.advance(400);
    expect(written(shown(fixture))).toEqual({});
  });

  it('takes nothing away once the page is gone', async () => {
    const fixture = await render(true);
    await turn(fixture, false);

    fixture.destroy();

    expect(() => {
      clock.advance(400);
    }).not.toThrow();
  });

  it('folds the element on to its end when what holds it goes while it folds, then takes it out of the flow', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    const folding = shown(fixture);
    clock.advance(100);

    fixture.destroy();
    const stopped = parseFloat(folding.style.height);
    clock.advance(100);

    expect(parseFloat(folding.style.height)).toBeLessThan(stopped);
    clock.advance(300);
    expect(folding.style.display).toBe('none');
  });

  it('stops the element where it is when what holds it goes while it unfolds', async () => {
    const fixture = await render(false);
    await turn(fixture, true);
    const unfolding = shown(fixture);
    clock.advance(100);

    fixture.destroy();
    const stopped = unfolding.style.height;
    clock.advance(100);

    expect(unfolding.style.height).toBe(stopped);
  });

  describe('with reduced motion', () => {
    beforeEach(() => {
      installTestScreen({ [REDUCED]: true });
    });

    it('shows the element at once', async () => {
      const fixture = await render(false);

      await turn(fixture, true);

      expect(written(shown(fixture))).toEqual({});
    });

    it('takes the element away at once', async () => {
      const fixture = await render(true);

      await turn(fixture, false);

      expect(block(fixture)).toBeNull();
    });
  });

  describe('before the motion has loaded', () => {
    it('shows the element at once', async () => {
      const fixture = await render(false, { loaded: false });

      await turn(fixture, true);

      expect(written(shown(fixture))).toEqual({});
    });

    it('takes the element away at once', async () => {
      const fixture = await render(true, { loaded: false });

      await turn(fixture, false);

      expect(block(fixture)).toBeNull();
    });
  });
});
