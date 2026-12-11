import { Component, DOCUMENT, forwardRef, inject, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type Box, drawBoxes, translated } from '../../../test/drawn-boxes';
import { installTestScreen } from '../../../test/media-queries';
import { type Actor, Demo, DemoCard, type Turn } from './demo-card';

// On the screen, where the card is drawn at half its size.
const FACE_LEFT = 100;
const FACE_TOP = 50;
const FACE_WIDTH = 200;
const BOXES: Record<string, Box> = {
  face: [FACE_LEFT, FACE_TOP, FACE_WIDTH, 150],
  list: [100, 50, 200, 40],
  one: [100, 50, 100, 40],
  first: [110, 60, 40, 20],
  two: [200, 50, 100, 40],
  second: [210, 60, 40, 20],
  under: [120, 120, 40, 20],
  unseen: [120, 120, 40, 20],
  untouchable: [120, 120, 40, 20],
  well: [100, 150, 200, 20],
  cut: [250, 100, 40, 60],
};

const OVER_FIRST: Box = [120, 70];
const OVER_SECOND: Box = [220, 70];
const BESIDE_SECOND: Box = [290, 85];

@Component({
  selector: 'app-test-demo',
  template: `
    <div class="list">
      <div class="one"><button class="first">1</button></div>
      <div class="two"><button class="second">2</button></div>
    </div>
    <button class="under">3</button>
    <button class="unseen" style="visibility: hidden">4</button>
    <button class="untouchable" style="pointer-events: none">5</button>
    <div class="well" style="overflow: hidden"><button class="cut">6</button></div>
  `,
  providers: [{ provide: Demo, useExisting: forwardRef(() => TestDemo) }],
})
class TestDemo extends Demo {
  static script: (actor: Actor) => Promise<void>;
  readonly page = inject(DOCUMENT);
  override readonly slides = [];

  override reset(): void {
    // Always as it starts.
  }

  override async play(actor: Actor): Promise<void> {
    await TestDemo.script(actor);
    await new Promise(() => undefined);
  }
}

@Component({
  imports: [DemoCard, TestDemo],
  template: `<app-demo-card [turn]="turn()"><app-test-demo /></app-demo-card>`,
})
class Host {
  readonly turn = signal<Turn>('rest');
}

const HEARD = [
  'pointerenter',
  'pointerleave',
  'pointerdown',
  'pointerup',
  'pointercancel',
  'click',
  'touchstart',
  'touchmove',
  'touchend',
];

describe('Hand', () => {
  let fixture: ComponentFixture<Host>;
  let boxes: Record<string, Box>;
  let heard: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    boxes = { ...BOXES };
    heard = [];
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(FACE_WIDTH * 2);
    drawBoxes((element) => {
      const drawn = boxes[element.classList[0] ?? ''];
      if (drawn || !element.classList.contains('pointer')) return drawn ?? null;
      const [x, y] = translated(element);
      return [FACE_LEFT + x / 2, FACE_TOP + y / 2];
    });
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function play(script: (actor: Actor) => Promise<void>, touch = false): Promise<void> {
    const screen = installTestScreen();
    if (touch) screen.set('(hover: none), (pointer: coarse)', true);
    TestDemo.script = script;
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    for (const name of Object.keys(BOXES)) {
      for (const type of HEARD) {
        element(`.${name}`).addEventListener(type, (event) => {
          if (event.target === event.currentTarget) heard.push(`${type} ${name}`);
        });
      }
    }
    fixture.componentInstance.turn.set('play');
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(150);
    heard = [];
  }

  async function pass(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  function element(selector: string): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector(selector)!;
  }

  function page(): Document {
    const demo = fixture.debugElement.query((found) => found.componentInstance instanceof TestDemo)
      .componentInstance as TestDemo;
    return demo.page;
  }

  function hovers(): string[] {
    return heard.filter((each) => /enter|leave/.test(each) && !each.endsWith('face'));
  }

  it('comes over what it moves to, and what that is in, and leaves what it was over', async () => {
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.moveTo(element('.second'));
    });
    await pass(649);
    expect(hovers()).toEqual(['pointerenter list', 'pointerenter one', 'pointerenter first']);

    heard = [];
    await pass(650);
    expect(hovers()).toEqual([
      'pointerleave first',
      'pointerleave one',
      'pointerenter two',
      'pointerenter second',
    ]);
  });

  it('comes over nothing on its way but what holds what it goes to', async () => {
    boxes['pointer'] = OVER_FIRST;
    await play((actor) => actor.moveTo(element('.second')));
    await pass(649);
    expect(hovers()).toEqual(['pointerenter list']);

    heard = [];
    await pass(1);
    expect(hovers()).toEqual(['pointerenter two', 'pointerenter second']);
  });

  it('leaves what it was over a moment after it is off it', async () => {
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.moveTo(element('.under'));
    });
    await pass(650);
    heard = [];
    boxes['pointer'] = OVER_SECOND;
    await pass(190);
    expect(hovers()).toEqual([]);

    await pass(60);
    expect(hovers()).toEqual(['pointerleave first', 'pointerleave one']);
  });

  it('stays over what it is off for an instant, however many times', async () => {
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.moveTo(element('.under'));
    });
    await pass(650);
    heard = [];
    for (const at of [OVER_SECOND, OVER_FIRST, OVER_SECOND, OVER_FIRST]) {
      boxes['pointer'] = at;
      await pass(100);
    }

    expect(hovers()).toEqual([]);
  });

  it('leaves what it was over only as it comes over what is next', async () => {
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.moveTo(element('.second'));
    });
    await pass(650);
    heard = [];
    boxes['pointer'] = BESIDE_SECOND;
    await pass(140);
    expect(hovers()).toEqual([]);

    boxes['pointer'] = OVER_SECOND;
    await pass(17);
    expect(hovers()).toEqual([
      'pointerleave first',
      'pointerleave one',
      'pointerenter two',
      'pointerenter second',
    ]);
  });

  it('comes over all that it drags across', async () => {
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.down();
      await actor.moveTo(element('.under'));
    });
    await pass(700);
    heard = [];
    boxes['pointer'] = OVER_SECOND;
    await pass(200);

    expect(hovers()).toEqual([
      'pointerleave first',
      'pointerleave one',
      'pointerenter two',
      'pointerenter second',
    ]);
  });

  it('marks what it is over, as a mouse does with `:hover`', async () => {
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.moveTo(element('.second'));
    });
    await pass(1300);

    expect(element('.second').classList).toContain('pointed');
    expect(element('.two').classList).toContain('pointed');
    expect(element('.first').classList).not.toContain('pointed');
  });

  it('presses what it is over', async () => {
    await play((actor) => actor.click(element('.first')));
    let presses = 0;
    element('.first').addEventListener('click', ({ detail }) => (presses = detail));
    await pass(650);
    heard = [];
    await pass(1);
    expect(element('.pointer').classList).toContain('down');
    await pass(400);

    expect(heard.filter((each) => !/enter|leave/.test(each))).toEqual([
      'pointerup first',
      'click first',
    ]);
    expect(presses).toBe(1);
    expect(element('.pointer').classList).not.toContain('down');
  });

  it('clicks what holds both where it pressed and where it let go, as a browser does', async () => {
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.down();
      await actor.moveTo(element('.second'));
      await actor.up();
    });
    await pass(2000);

    expect(heard).toContain('pointerdown first');
    expect(heard).toContain('pointerup second');
    expect(heard.filter((each) => each.startsWith('click'))).toEqual(['click list']);
  });

  it('presses neither what is hidden, nor what lets a press through, nor what is cut', async () => {
    await play(async (actor) => {
      await actor.click(element('.unseen'));
      await actor.click(element('.cut'));
    });
    await pass(3000);

    const clicks = heard.filter((each) => each.startsWith('click'));
    expect(clicks).toEqual(['click under']);
  });

  it('presses what is in sight of what is cut', async () => {
    await play((actor) => actor.click(element('.cut'), { x: 0.5, y: 0.9 }));
    await pass(3000);

    expect(heard).toContain('click cut');
  });

  it('drags before the card alone, not before the visitor’s page', async () => {
    const told: string[] = [];
    const outside = vi.fn();
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.down();
      await actor.moveTo(element('.second'), { x: 0.5, y: 0.5 }, 300);
      await actor.up();
    });
    for (const type of ['pointermove', 'pointerup', 'pointerdown', 'click']) {
      document.addEventListener(type, outside);
      page().addEventListener(type, (event) => {
        const { clientX, clientY, buttons } = event as PointerEvent;
        told.push(`${type} ${clientX},${clientY} ${buttons}`);
      });
    }
    await pass(790);
    told.length = 0;
    await pass(310);
    await pass(140);

    expect(told).toContain('pointermove 230,70 1');
    expect(told.at(-1)).toBe('pointerup 230,70 0');
    expect(outside).not.toHaveBeenCalled();
    for (const type of ['pointermove', 'pointerup', 'pointerdown', 'click']) {
      document.removeEventListener(type, outside);
    }
  });

  it('tells what is in the card what is under a place of the screen', async () => {
    await play(() => Promise.resolve());

    expect(page().elementFromPoint(120, 70)).toBe(element('.first'));
    expect(page().elementFromPoint(130, 130)).toBe(element('.under'));
    expect(page().elementFromPoint(5, 5)).toBeNull();
  });

  it('gives up what it was doing when the card stops', async () => {
    const cancelled = vi.fn();
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.down();
      await actor.wait(5000);
    });
    page().addEventListener('pointercancel', cancelled);
    await pass(1000);
    heard = [];
    fixture.componentInstance.turn.set('pause');
    fixture.detectChanges();

    expect(cancelled).toHaveBeenCalledOnce();
    expect(heard).toContain('pointercancel first');
    expect(hovers()).toEqual(['pointerleave first', 'pointerleave one', 'pointerleave list']);
    expect(element('.pointer').classList).not.toContain('down');
    heard = [];
    await pass(1000);
    expect(heard).toEqual([]);
  });

  it('cancels nothing when it stops without a press', async () => {
    const cancelled = vi.fn();
    await play((actor) => actor.click(element('.first')));
    page().addEventListener('pointercancel', cancelled);
    await pass(2000);
    fixture.componentInstance.turn.set('pause');
    fixture.detectChanges();

    expect(cancelled).not.toHaveBeenCalled();
  });

  it('is a finger where there is no mouse: it hovers nothing, and slides what it presses', async () => {
    const moves: number[] = [];
    await play(async (actor) => {
      await actor.moveTo(element('.first'));
      await actor.down();
      await actor.moveTo(element('.second'), { x: 0.5, y: 0.5 }, 300);
      await actor.up();
    }, true);
    element('.first').addEventListener('touchmove', (event) => {
      const [touch] = event.touches;
      if (touch && event.cancelable) moves.push(touch.clientX);
    });
    await pass(2000);

    expect(hovers()).toEqual([]);
    expect(element('.pointed')).toBeNull();
    expect(heard.find((each) => each.startsWith('touch'))).toBe('touchstart first');
    expect(moves.at(-1)).toBe(230);
    expect(heard.filter((each) => each.startsWith('touch')).at(-1)).toBe('touchend first');
  });

  it('touches nothing where there is a mouse', async () => {
    await play((actor) => actor.click(element('.first')));
    await pass(2000);

    expect(heard.some((each) => each.startsWith('touch'))).toBe(false);
  });
});
