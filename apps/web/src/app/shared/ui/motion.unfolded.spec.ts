import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion, Unfolded } from './motion';

const REDUCED = '(prefers-reduced-motion: reduce)';

@Component({
  imports: [Unfolded],
  styles: '.block { height: 30px; margin: 16px 0 8px; padding: 4px 0 2px; }',
  template: `<p>Antes</p>
    <div class="block" [appUnfolded]="open()"><input /></div>
    <p>Después</p>`,
})
class Host {
  readonly open = signal(false);
}

describe('Unfolded', () => {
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

  function block(fixture: ComponentFixture<Host>): HTMLElement {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.block');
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

  it('hides the element, nothing written on it, when the page first draws it closed', async () => {
    const fixture = await render(false);

    expect(block(fixture).hidden).toBe(true);
    expect(written(block(fixture))).toEqual({});
  });

  it('shows the element at once, nothing written on it, when the page first draws it open', async () => {
    const fixture = await render(true);

    expect(block(fixture).hidden).toBe(false);
    expect(written(block(fixture))).toEqual({});
  });

  it('unfolds the element as it opens, from no height, no room around it and no opacity', async () => {
    const fixture = await render(false);

    await turn(fixture, true);

    expect(block(fixture).hidden).toBe(false);
    expect(written(block(fixture))).toEqual({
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

  it('unfolds the element to its own height in 0.4 s, giving it its own styles back', async () => {
    const fixture = await render(false);
    await turn(fixture, true);

    clock.advance(399);
    expect(parseFloat(written(block(fixture))['height'] ?? '')).toBeCloseTo(30, 0);

    clock.advance(1);
    expect(written(block(fixture))).toEqual({});
  });

  it('folds the element as it closes, and hides it once folded with its own styles back', async () => {
    const fixture = await render(true);

    await turn(fixture, false);
    clock.advance(200);

    expect(block(fixture).hidden).toBe(false);
    expect(Number(block(fixture).style.opacity)).toBeLessThan(1);

    clock.advance(200);
    expect(block(fixture).hidden).toBe(true);
    expect(written(block(fixture))).toEqual({});
  });

  it('keeps what the element holds while closed', async () => {
    const fixture = await render(true);
    const field = block(fixture).querySelector('input');

    await turn(fixture, false);
    clock.advance(400);
    await turn(fixture, true);

    expect(block(fixture).querySelector('input')).toBe(field);
  });

  it('unfolds again to its own height what was folded and hidden', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    clock.advance(400);

    await turn(fixture, true);

    expect(block(fixture).style.height).toBe('0px');
    clock.advance(399);
    expect(parseFloat(written(block(fixture))['height'] ?? '')).toBeCloseTo(30, 0);
  });

  it('keeps what it holds out of reach while it folds, and gives it back as it turns round', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    clock.advance(200);

    expect(block(fixture).inert).toBe(true);
    await turn(fixture, true);
    expect(block(fixture).inert).toBe(false);
  });

  it('opens again within reach what it hid once folded', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    clock.advance(400);

    await turn(fixture, true);
    expect(block(fixture).inert).toBe(false);
  });

  it('turns round when opened again while it folds, never hidden', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    clock.advance(200);

    await turn(fixture, true);
    clock.advance(400);

    expect(block(fixture).hidden).toBe(false);
    expect(written(block(fixture))).toEqual({});
  });

  it('folds from where it is when closed while it unfolds, and then hides it', async () => {
    const fixture = await render(false);
    await turn(fixture, true);
    clock.advance(100);
    const opacity = Number(block(fixture).style.opacity);

    await turn(fixture, false);
    clock.advance(20);

    expect(Number(block(fixture).style.opacity)).toBeLessThan(opacity);
    clock.advance(80);
    expect(block(fixture).hidden).toBe(true);
  });

  it('hides it at once, nothing written on it, when closed before it has started to unfold', async () => {
    const fixture = await render(false);
    await turn(fixture, true);

    await turn(fixture, false);
    clock.advance(16);

    expect(block(fixture).hidden).toBe(true);
    expect(written(block(fixture))).toEqual({});
  });

  it('stops once the page is gone', async () => {
    const fixture = await render(true);
    await turn(fixture, false);
    const folding = block(fixture);

    fixture.destroy();

    expect(() => {
      clock.advance(400);
    }).not.toThrow();
    expect(folding.hidden).toBe(false);
  });

  describe('with reduced motion', () => {
    beforeEach(() => {
      installTestScreen({ [REDUCED]: true });
    });

    it('shows the element at once', async () => {
      const fixture = await render(false);

      await turn(fixture, true);

      expect(block(fixture).hidden).toBe(false);
      expect(written(block(fixture))).toEqual({});
    });

    it('hides the element at once', async () => {
      const fixture = await render(true);

      await turn(fixture, false);

      expect(block(fixture).hidden).toBe(true);
    });
  });
});
