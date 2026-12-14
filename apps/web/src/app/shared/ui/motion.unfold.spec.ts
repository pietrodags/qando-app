import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion, type MotionCurve, Swap, SwapFoot, Unfold, Unfolded } from './motion';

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
  imports: [Swap, SwapFoot, Unfold, Unfolded],
  template: `<div class="box">
    @if (left()) {
      <div appSwap><p>Después</p></div>
    } @else {
      <div appSwap>
        <div class="over-foot" *appUnfold="open()"><span>Encima</span></div>
        <div appSwapFoot>
          <div class="in-foot" *appUnfold="open()"><span>En el pie</span></div>
          <div class="kept" [appUnfolded]="open()"><span>Guardado</span></div>
        </div>
      </div>
    }
  </div>`,
})
class PartHost {
  readonly open = signal(true);
  readonly left = signal(false);
}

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

  it('leaves the element where it stopped when what holds it goes while it folds', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    const folding = shown(fixture);
    clock.advance(100);

    fixture.destroy();

    expect(folding.style.display).toBe('');
    expect(folding.style.height).not.toBe('');
  });

  describe('in a part that leaves (`Swap`)', () => {
    beforeEach(() => {
      // A part that leaves is held on the page by Angular's leave animations, off in tests by
      // default.
      TestBed.configureTestingModule({ animationsEnabled: true });
    });

    it("takes the element out of the flow when it was folding in the part's foot, and leaves it where it stopped over the foot", async () => {
      await TestBed.inject(Motion).load();
      const fixture = TestBed.createComponent(PartHost);
      await fixture.whenStable();
      fixture.componentInstance.open.set(false);
      await fixture.whenStable();
      const page = fixture.nativeElement as HTMLElement;
      const inFoot = page.querySelector<HTMLElement>('.in-foot');
      const overFoot = page.querySelector<HTMLElement>('.over-foot');
      clock.advance(100);

      fixture.componentInstance.left.set(true);
      await fixture.whenStable();

      expect([inFoot?.style.display, overFoot?.style.display]).toEqual(['none', '']);
    });

    it("leaves the element where it stopped in the part's foot when it had turned round to unfold", async () => {
      await TestBed.inject(Motion).load();
      const fixture = TestBed.createComponent(PartHost);
      await fixture.whenStable();
      fixture.componentInstance.open.set(false);
      await fixture.whenStable();
      const kept = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.kept');
      clock.advance(100);
      fixture.componentInstance.open.set(true);
      await fixture.whenStable();
      clock.advance(100);

      fixture.componentInstance.left.set(true);
      await fixture.whenStable();

      expect(kept?.style.display).toBe('');
    });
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
