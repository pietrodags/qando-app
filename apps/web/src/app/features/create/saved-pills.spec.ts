import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion } from '../../shared/ui/motion';
import { type SavedPill, SavedPills } from './saved-pills';
import pillsStyles from './saved-pills.scss' with { loader: 'text' };

interface Named extends SavedPill<string> {
  readonly label: string;
}

function named(item: string): Named {
  return {
    item,
    label: `The ${item} one`,
    removeTitle: `Remove ${item}`,
    removeName: `Remove the ${item} one`,
  };
}

// A stacked pill is 28 px tall, 8 px from the next.
const PILL = 28;
const GAP = 8;

@Component({
  imports: [SavedPills],
  template: `<app-saved-pills
    [pills]="pills()"
    [touch]="touch()"
    [stacked]="stacked()"
    [removable]="removable()"
    [(pinned)]="pinned"
    (previewed)="previewed.push($event)"
    (removed)="remove($event)"
  >
    <ng-template let-pill
      ><b class="label">{{ pill.label }}</b></ng-template
    >
  </app-saved-pills>`,
})
class Host {
  readonly pills = signal<readonly Named[]>([]);
  readonly touch = signal(false);
  readonly stacked = signal(false);
  readonly removable = signal(true);
  readonly pinned = signal<string | null>(null);
  readonly previewed: (string | null)[] = [];
  readonly removed: string[] = [];
  deleting = false;

  remove(item: string): void {
    this.removed.push(item);
    if (this.deleting) this.pills.update((pills) => pills.filter((each) => each.item !== item));
  }
}

@Component({
  imports: [SavedPills],
  template: `<app-saved-pills [pills]="pills()">
    <ng-template let-pill>{{ pill.label }}</ng-template>
  </app-saved-pills>`,
})
class PlainHost {
  readonly pills = signal<readonly Named[]>([]);
}

describe('SavedPills', () => {
  let fixture: ComponentFixture<Host>;
  let page: Host;
  let scrolls: ScrollToOptions[];

  function layOut(): void {
    const top = 100;
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      const index = Array.from(list().children).indexOf(this);
      return index === -1 ? 0 : top + index * (PILL + GAP);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      const index = Array.from(list().children).indexOf(this);
      return index === -1 ? 0 : PILL;
    });
    Object.defineProperty(list(), 'scrollHeight', {
      get: () => list().children.length * (PILL + GAP) - GAP,
    });
    Object.defineProperty(list(), 'clientHeight', {
      get: () =>
        list().style.blockSize === ''
          ? list().scrollHeight
          : Number.parseFloat(list().style.blockSize),
    });
    // As its stylesheet has it, the list scrolls only while it is folded: until then a browser
    // drops whatever scroll is asked of it.
    list().scrollTo = ((options: ScrollToOptions) => {
      if (list().classList.contains('folded')) scrolls.push(options);
    }) as HTMLElement['scrollTo'];
  }

  async function render(
    items: readonly string[],
    prepare: (host: Host) => void = () => undefined,
  ): Promise<void> {
    fixture = TestBed.createComponent(Host);
    page = fixture.componentInstance;
    page.pills.set(items.map(named));
    prepare(page);
    scrolls = [];
    layOut();
    await fixture.whenStable();
  }

  async function show(items: readonly string[]): Promise<void> {
    page.pills.set(items.map(named));
    await fixture.whenStable();
  }

  function host(): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-saved-pills')!;
  }

  function list(): HTMLElement {
    return host().querySelector<HTMLElement>('ul.pills')!;
  }

  function all(selector: string): HTMLElement[] {
    return [...host().querySelectorAll<HTMLElement>(selector)];
  }

  function pill(place: number): {
    item: HTMLElement;
    view: HTMLElement;
    remove: HTMLElement | null;
  } {
    const item = all('.pill')[place];
    const view = item?.querySelector<HTMLElement>('.pill-view');
    if (!item || !view) throw new Error(`No pill ${String(place)}`);
    return { item, view, remove: item.querySelector<HTMLElement>('.remove') };
  }

  function pressed(): (string | null)[] {
    return all('.pill-view').map((each) => each.getAttribute('aria-pressed'));
  }

  async function click(target: HTMLElement | null): Promise<void> {
    if (!target) throw new Error('Nothing to press');
    target.click();
    await fixture.whenStable();
  }

  async function point(target: Element, type: string, pointerType = 'mouse'): Promise<void> {
    const event = new PointerEvent(type, { pointerType });
    target.dispatchEvent(event);
    await fixture.whenStable();
  }

  beforeEach(() => {
    installTestScreen();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has a pill for each item, in order, each reading what the page’s template gives it', async () => {
    await render(['first', 'second']);

    expect(all('ul > li')).toHaveLength(2);
    expect(all('.pill-view').map((each) => each.textContent.trim())).toEqual([
      'The first one',
      'The second one',
    ]);
    expect(pill(0).view.querySelector('b.label')?.textContent).toBe('The first one');
    expect(pill(0).view.hasAttribute('aria-label')).toBe(false);
    expect(all('button').every((each) => each.getAttribute('type') === 'button')).toBe(true);
  });

  it('keeps its pills when the page gives new ones for the same items', async () => {
    await render(['first', 'second']);
    const before = all('.pill-view');

    await show(['first', 'second']);

    expect(all('.pill-view')).toEqual(before);
    expect(all('.pill-view')[0]).toBe(before[0]);
  });

  it('is for a mouse, its pills side by side however many, until the page says otherwise', async () => {
    const plain = TestBed.createComponent(PlainHost);
    plain.componentInstance.pills.set(['first', 'second', 'third', 'fourth', 'fifth'].map(named));
    await plain.whenStable();

    const pills = (plain.nativeElement as HTMLElement).querySelector('app-saved-pills')!;
    expect(pills.classList.contains('stacked')).toBe(false);
    expect(pills.querySelectorAll('button.fold')).toHaveLength(0);
    expect(pills.classList.contains('touch')).toBe(false);
    expect(pills.querySelectorAll('button.remove')).toHaveLength(5);
  });

  it('pins the item of the pill pressed, another one after it, and lets go on a second press', async () => {
    await render(['first', 'second']);
    expect(pressed()).toEqual(['false', 'false']);

    await click(pill(1).view);
    expect(page.pinned()).toBe('second');
    expect(pressed()).toEqual(['false', 'true']);
    expect(all('.pill').map((each) => each.classList.contains('pinned'))).toEqual([false, true]);

    await click(pill(0).view);
    expect(page.pinned()).toBe('first');
    expect(pressed()).toEqual(['true', 'false']);

    await click(pill(0).view);
    expect(page.pinned()).toBeNull();
    expect(pressed()).toEqual(['false', 'false']);
  });

  it('shows as pinned the item the page pins', async () => {
    await render(['first', 'second']);

    page.pinned.set('first');
    await fixture.whenStable();

    expect(pressed()).toEqual(['true', 'false']);
  });

  it('tells which item the mouse is over, and when it leaves', async () => {
    await render(['first', 'second']);

    await point(pill(1).item, 'pointerenter');
    expect(page.previewed).toEqual(['second']);

    await point(pill(1).item, 'pointerleave');
    expect(page.previewed).toEqual(['second', null]);
  });

  it('does not take a finger’s touch for a mouse resting', async () => {
    await render(['first', 'second'], (made) => {
      made.touch.set(true);
    });

    await point(pill(0).item, 'pointerenter', 'touch');

    expect(page.previewed).toEqual([]);
  });

  describe('the "−" of a pill', () => {
    it('is on every pill while none is pinned, with the tip and the name its pill gives', async () => {
      await render(['first', 'second']);

      expect(host().classList.contains('touch')).toBe(false);
      expect(all('.remove').map((each) => each.getAttribute('aria-label'))).toEqual([
        'Remove the first one',
        'Remove the second one',
      ]);
      expect(all('.remove').map((each) => each.title)).toEqual(['Remove first', 'Remove second']);
      expect(pill(0).remove?.textContent.trim()).toBe('−');

      await click(pill(0).view);
      expect(all('.remove')).toEqual([]);

      await click(pill(0).view);
      expect(all('.remove')).toHaveLength(2);
    });

    it('is only on the pinned pill without a mouse', async () => {
      await render(['first', 'second'], (made) => {
        made.touch.set(true);
      });
      expect(host().classList.contains('touch')).toBe(true);
      expect(all('.remove')).toEqual([]);

      await click(pill(1).view);

      expect(pill(0).remove).toBeNull();
      expect(pill(1).remove?.getAttribute('aria-label')).toBe('Remove the second one');
    });

    it('is on no pill while the page says they are not to be removed, with a mouse or without', async () => {
      await render(['first', 'second'], (host) => {
        host.removable.set(false);
      });
      expect(all('.remove')).toEqual([]);

      page.touch.set(true);
      page.pinned.set('second');
      await fixture.whenStable();
      expect(all('.remove')).toEqual([]);

      page.removable.set(true);
      await fixture.whenStable();
      expect(pill(1).remove).not.toBeNull();
    });

    it('tells the page which item to delete', async () => {
      await render(['first', 'second']);

      await click(pill(1).remove);

      expect(page.removed).toEqual(['second']);
    });

    it('gives the focus to the pill that takes the place of the deleted one', async () => {
      await render(['first', 'second', 'third'], (made) => {
        made.deleting = true;
      });

      await click(pill(1).remove);

      expect(document.activeElement).toBe(pill(1).view);
      expect(pill(1).view.textContent).toContain('The third one');
    });

    it('gives the focus to the pill that takes the place of the first one, not to the last', async () => {
      await render(['first', 'second', 'third'], (made) => {
        made.deleting = true;
      });

      await click(pill(0).remove);

      expect(document.activeElement).toBe(pill(0).view);
      expect(pill(0).view.textContent).toContain('The second one');
    });

    it('gives the focus to the last pill when the last one is deleted', async () => {
      await render(['first', 'second', 'third'], (made) => {
        made.deleting = true;
      });

      await click(pill(2).remove);

      expect(document.activeElement).toBe(pill(1).view);
    });

    it('leaves the focus where it is while the page keeps the item', async () => {
      await render(['first', 'second']);
      pill(0).remove?.focus();

      await click(pill(0).remove);

      expect(document.activeElement).toBe(pill(0).remove);
    });
  });

  describe('as a pill joins', () => {
    let clock: MotionClock;

    beforeEach(async () => {
      installTestScreen();
      clock = installMotionClock();
      await TestBed.inject(Motion).load();
    });

    afterEach(() => {
      clock.uninstall();
    });

    const seen = (): string[] => all('.pill').map(({ style }) => style.opacity);

    it('fades it in, the others as they are', async () => {
      await render(['first', 'second']);
      expect(seen()).toEqual(['', '']);

      await show(['first', 'new', 'second']);
      expect(seen()).toEqual(['', '0', '']);

      clock.advance(200);
      expect(seen()).toEqual(['', '', '']);
    });

    it('fades in all that join at once', async () => {
      await render(['first']);

      await show(['second', 'third', 'fourth']);

      expect(seen()).toEqual(['0', '0', '0']);
    });

    it('shows at once the one that takes the place of another', async () => {
      await render(['first', 'second']);

      await show(['first', 'changed']);

      expect(seen()).toEqual(['', '']);
    });
  });

  describe('asked to give the focus to the pill of an item', () => {
    function asked(): SavedPills<string> {
      return fixture.debugElement.query(By.directive(SavedPills))
        .componentInstance as SavedPills<string>;
    }

    it('gives it once the list is drawn with what the page has just changed', async () => {
      await render(['first', 'second']);
      pill(0).view.focus();

      page.pills.set(['second', 'third'].map(named));
      asked().focus('third');
      await fixture.whenStable();

      expect(document.activeElement).toBe(pill(1).view);
      expect(pill(1).view.textContent).toContain('The third one');
    });

    it('leaves the focus where it is when no pill is of that item', async () => {
      await render(['first', 'second']);
      pill(0).view.focus();

      asked().focus('third');
      await fixture.whenStable();

      expect(document.activeElement).toBe(pill(0).view);
    });
  });

  describe('stacked', () => {
    const FIVE = ['first', 'second', 'third', 'fourth', 'fifth'];
    const FOUR = FIVE.slice(0, 4);
    const stacked = (made: Host): void => {
      made.stacked.set(true);
    };

    function folds(): HTMLElement[] {
      return all('button.fold');
    }

    function asked(): (number | undefined)[] {
      return scrolls.map((scroll) => scroll.top);
    }

    it('says so to its stylesheet, and only then', async () => {
      await render(FOUR);
      expect(host().classList.contains('stacked')).toBe(false);

      page.stacked.set(true);
      await fixture.whenStable();

      expect(host().classList.contains('stacked')).toBe(true);
    });

    it('shows four pills at most, the rest under ︿ ﹀, which are not for the keyboard', async () => {
      await render(FIVE, stacked);

      expect(list().style.blockSize).toBe(`${String(4 * PILL + 3 * GAP)}px`);
      expect(list().classList).toContain('folded');
      expect(folds().map((each) => each.textContent.trim())).toEqual(['︿', '﹀']);
      expect(folds()[0]?.nextElementSibling).toBe(list());
      expect(folds()[1]?.previousElementSibling).toBe(list());
      for (const each of folds()) {
        expect(each.getAttribute('type')).toBe('button');
        expect(each.getAttribute('aria-hidden')).toBe('true');
        expect(each.tabIndex).toBe(-1);
      }
      expect(folds().map((each) => each.classList.contains('spent'))).toEqual([true, false]);
    });

    it('moves a pill down with ﹀ and back up with ︿, each greyed where it has nothing to show', async () => {
      await render(FIVE, stacked);

      folds()[1]?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      folds()[1]?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      expect(asked()).toEqual([PILL + GAP]);

      list().scrollTop = PILL + GAP;
      list().dispatchEvent(new Event('scroll'));
      list().dispatchEvent(new Event('scrollend'));
      await fixture.whenStable();
      expect(folds().map((each) => each.classList.contains('spent'))).toEqual([false, true]);

      folds()[0]?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      folds()[0]?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      expect(asked()).toEqual([PILL + GAP, 0]);
    });

    it('has no ︿ ﹀ while its pills are four or fewer', async () => {
      await render(FOUR, stacked);

      expect(list().style.blockSize).toBe('');
      expect(list().classList).not.toContain('folded');
      expect(folds()).toEqual([]);
    });

    it('never folds side by side, however many pills', async () => {
      await render(FIVE);

      expect(list().style.blockSize).toBe('');
      expect(list().classList).not.toContain('folded');
      expect(folds()).toEqual([]);
    });

    it('brings into sight a pill that joins below the ones shown', async () => {
      await render(FIVE, stacked);
      expect(asked()).toEqual([]);

      await show([...FIVE, 'sixth']);

      // The sixth at the bottom: two pills down.
      expect(scrolls).toEqual([{ top: 2 * (PILL + GAP), behavior: 'smooth' }]);
    });

    it('brings into sight a pill that joins above the ones shown', async () => {
      await render(FIVE, stacked);
      list().scrollTop = PILL + GAP;
      list().dispatchEvent(new Event('scroll'));
      list().dispatchEvent(new Event('scrollend'));

      await show(['zeroth', ...FIVE]);

      expect(asked()).toEqual([0]);
    });

    it('folds with the fifth pill and brings it into sight, and unfolds without it', async () => {
      await render(FOUR, stacked);

      await show(FIVE);
      expect(list().classList).toContain('folded');
      expect(folds()).toHaveLength(2);
      expect(asked()).toEqual([PILL + GAP]);

      await show(FOUR);
      expect(list().style.blockSize).toBe('');
      expect(folds()).toEqual([]);
    });

    it('stays where it was scrolled to when a pill leaves, or comes anew for the same item', async () => {
      await render([...FIVE, 'sixth'], stacked);
      list().scrollTop = PILL + GAP;
      list().dispatchEvent(new Event('scroll'));
      list().dispatchEvent(new Event('scrollend'));

      await show(FIVE);
      await show(FIVE);

      expect(list().classList).toContain('folded');
      expect(scrolls).toEqual([]);
    });

    it('stays where it is when the pill that joins is in sight, or when one leaves', async () => {
      await render(FIVE, stacked);

      await show(['first', 'new', ...FIVE.slice(1)]);
      await show(FIVE);
      // New pills for the same items are no new item.
      await show(FIVE);

      expect(scrolls).toEqual([]);
    });
  });

  it('is styled only with tokens', () => {
    expect(literalValues(pillsStyles)).toEqual([]);
  });
});
