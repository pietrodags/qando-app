import { Component, signal, viewChild } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { CardLens } from './card-lens';
import styles from './card-lens.scss' with { loader: 'text' };
import type { Shot } from './lens-pose';

const SHOT: Shot = {
  focus: '.detail',
  at: 0.5,
  zoom: 1,
  tilt: { x: 30, y: 10, z: -20 },
  distance: 1.4,
};
const TILE = { morph: 0, tile: 315, whole: 1, width: 600, height: 300 };

@Component({
  imports: [CardLens],
  template: `<app-card-lens [shot]="shot()">
    <div class="block">
      <p class="detail">a</p>
      <p class="detail">b</p>
      <select>
        <option>one</option>
        <option>two</option>
      </select>
    </div>
  </app-card-lens>`,
})
class Host {
  readonly shot = signal<Shot>(SHOT);
  readonly lens = viewChild.required(CardLens);
}

describe('CardLens', () => {
  let fixture: ComponentFixture<Host>;
  let frame: HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    frame = (fixture.nativeElement as HTMLElement).querySelector('app-card-lens')!;
  });

  function show(view: Partial<typeof TILE> = {}): void {
    fixture.componentInstance.lens().show({ ...TILE, ...view });
  }

  function posed(): HTMLElement {
    return frame.querySelector('.posed')!;
  }

  function lay(element: Element, box: Record<string, unknown>): void {
    for (const [name, value] of Object.entries(box)) {
      Object.defineProperty(element, name, { value, configurable: true });
    }
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('shows the card itself, nothing drawn over it', () => {
    show({ morph: 1 });

    expect(frame.classList).toContain('real');
    expect(posed().style.transform).toBe('');
    expect(posed().textContent).toContain('a');
  });

  it('draws the card itself smaller where it does not fit, from its top', () => {
    show({ morph: 1, whole: 0.8 });

    expect(posed().style.transform).toBe('scale(0.8000)');
    expect(posed().style.transformOrigin).toBe('top center');
  });

  it('shows the card as a tile, in the middle of its box', () => {
    show();

    expect(frame.classList).not.toContain('real');
    const property = (name: string) => frame.style.getPropertyValue(name);
    expect(property('--lens-w')).toBe('315.00px');
    expect(property('--lens-h')).toBe('406.35px');
    expect(property('--lens-side')).toBe('142.50px');
    expect(property('--lens-bottom')).toBe('-106.35px');
    expect(property('--lens-r')).toBe('18.90px');
    expect(property('--lens-blur')).toBe('1.0000');
    expect(property('--lens-away')).toBe('1.0000');
    expect(posed().style.transform).toContain('rotateX(30.000deg)');
  });

  it('goes back to the card after the tile, and to the tile after the card', () => {
    show();
    show({ morph: 1 });
    expect(frame.classList).toContain('real');
    expect(posed().style.transform).toBe('');

    show();
    expect(frame.classList).not.toContain('real');
    expect(posed().style.transform).toContain('rotateX');
  });

  it('frames the first detail that is on screen, wherever it is in the card', () => {
    const [hidden, shown] = [...frame.querySelectorAll('.detail')] as [Element, Element];
    lay(hidden, { offsetParent: null, offsetWidth: 999, offsetHeight: 999 });
    const block = frame.querySelector('.block')!;
    lay(shown, {
      offsetParent: block,
      offsetLeft: 20,
      offsetTop: 30,
      offsetWidth: 100,
      offsetHeight: 40,
    });
    lay(block, { offsetParent: posed(), offsetLeft: 100, offsetTop: 10 });

    show();

    expect(posed().style.transformOrigin).toBe('170.00px 60.00px');
  });

  it('looks for the detail again only once the card has another size', () => {
    const shown = frame.querySelector('.detail')!;
    lay(shown, {
      offsetParent: posed(),
      offsetLeft: 10,
      offsetTop: 0,
      offsetWidth: 0,
      offsetHeight: 0,
    });
    show();
    lay(shown, { offsetLeft: 50 });

    show({ morph: 0.1 });
    expect(posed().style.transformOrigin).toBe('10.00px 0.00px');

    show({ morph: 0.1, height: 320 });
    expect(posed().style.transformOrigin).toBe('50.00px 0.00px');
  });

  describe('when what it holds changes at once', () => {
    let fade: { keyframes: unknown; options: unknown; end: () => void } | null;

    beforeEach(() => {
      fade = null;
      HTMLElement.prototype.animate = vi.fn((keyframes: unknown, options: unknown) => {
        let end: () => void = () => undefined;
        const finished = new Promise<void>((resolve) => (end = resolve));
        fade = { keyframes, options, end };
        return { finished } as never;
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
      vi.restoreAllMocks();
    });

    function change(): void {
      fixture.componentInstance.lens().dissolve(() => {
        frame.querySelector('.detail')!.textContent = 'changed';
      });
    }

    function drawn(): HTMLElement[] {
      return [...frame.querySelectorAll<HTMLElement>('.posed')];
    }

    it('fades what it drew out over what it draws now', async () => {
      change();

      const [now, before] = drawn();
      expect(now!.querySelector('.detail')?.textContent).toBe('changed');
      expect(before!.querySelector('.detail')?.textContent).toBe('a');
      expect(before!.classList).toContain('before');
      expect(fade?.keyframes).toEqual({ opacity: [1, 0] });
      expect(fade?.options).toEqual({ duration: 500, easing: 'ease-in-out' });

      fade?.end();
      await new Promise((done) => setTimeout(done));
      expect(drawn()).toEqual([now]);
    });

    it('fades it out as fast as it is asked to', () => {
      fixture.componentInstance.lens().dissolve(() => undefined, 300);

      expect(fade?.options).toEqual({ duration: 300, easing: 'ease-in-out' });
      expect(frame.style.getPropertyValue('--dissolve')).toBe('300ms');
    });

    it('fades it out as it was drawn, however it draws it now', () => {
      show();
      const { transform } = posed().style;
      change();
      show({ morph: 0.2 });

      const [now, before] = drawn();
      expect(before!.style.transform).toBe(transform);
      expect(now!.style.transform).not.toBe(transform);
    });

    it('fades it out as large as the card itself, which grows meanwhile', () => {
      show({ morph: 1, whole: 0.94 });
      change();
      show({ morph: 1, whole: 0.97 });
      expect(drawn().map(({ style }) => style.transform)).toEqual([
        'scale(0.9700)',
        'scale(0.9700)',
      ]);

      show({ morph: 1 });
      expect(drawn().map(({ style }) => style.transform)).toEqual(['', '']);
    });

    it('fades it out on its way to a tile as the card it is over', () => {
      show({ morph: 1 });
      change();
      show({ morph: 0.9 });

      const [now, before] = drawn();
      expect(now!.style.transform).toContain('rotateX');
      expect(before!.style.transform).toBe(now!.style.transform);
      expect(before!.style.transformOrigin).toBe(now!.style.transformOrigin);
    });

    it('changes at once on a page that nobody sees, where no fade would end', () => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      change();

      expect(drawn()).toHaveLength(1);
      expect(frame.querySelector('.detail')?.textContent).toBe('changed');
    });

    it('fades it out as far down as it was scrolled', () => {
      frame.querySelector('.block')!.scrollTop = 120;
      change();

      expect(drawn()[1]!.querySelector('.block')?.scrollTop).toBe(120);
    });

    it('fades it out with what was chosen in it', () => {
      frame.querySelector('select')!.value = 'two';
      change();

      expect(drawn()[1]!.querySelector('select')?.value).toBe('two');
    });

    it('plays none of its entrances again as it goes', () => {
      const entrance = { cancel: vi.fn() };
      const playing = vi.spyOn(Element.prototype, 'getAnimations');
      playing.mockImplementation(function (this: Element) {
        return this.matches('.before') && this.isConnected ? [entrance as never] : [];
      });
      change();

      expect(playing).toHaveBeenCalledExactlyOnceWith({ subtree: true });
      expect(entrance.cancel).toHaveBeenCalledOnce();
    });
  });

  it('draws nothing while the card has no size', () => {
    show({ width: 0, tile: 0 });

    expect(frame.style.getPropertyValue('--lens-w')).toBe('');
    expect(posed().style.transform).toBe('');
  });

  it('blurs the tile more and more away from a band along the lines of text', () => {
    const blurs = [...frame.querySelectorAll<HTMLElement>('.blur')];

    expect(frame.style.getPropertyValue('--lens-band')).toBe('160deg');
    expect(blurs.map((blur) => blur.style.getPropertyValue('--radius'))).toEqual([
      '0.7px',
      '1.4px',
      '2.6px',
      '4.5px',
    ]);
    const edges = (blur: HTMLElement) =>
      ['whole-before', 'clear-before', 'clear-after', 'whole-after'].map((name) =>
        Math.round(parseFloat(blur.style.getPropertyValue(`--${name}`))),
      );
    expect(edges(blurs[0]!)).toEqual([30, 43, 57, 70]);
    expect(edges(blurs[3]!)).toEqual([0, 16, 84, 100]);
  });
});
