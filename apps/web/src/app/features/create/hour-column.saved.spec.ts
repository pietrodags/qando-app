import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { type DayTime, type DayTimes, NO_TIMES } from './day-times';
import { HourColumn } from './hour-column';

// As the stylesheet lays the hours out: rows of 35 px, 6 px apart.
const ROW = 35;
const GAP = 6;

function at(time: string): DayTime {
  return { kind: 'single', at: time };
}

function range(start: string, end: string): DayTime {
  return { kind: 'range', start, end };
}

@Component({
  imports: [HourColumn],
  template: `
    <button type="button" class="elsewhere">Elsewhere</button>
    <app-hour-column
      [(times)]="times"
      [full]="full"
      [touch]="touch()"
      [saving]="saving()"
      [elsewhere]="editedElsewhere()"
      (editingSaved)="editing.push($event)"
    />
  `,
})
class Host {
  readonly times = signal<DayTimes>(NO_TIMES);
  readonly full = signal(false);
  readonly editedElsewhere = signal(false);
  readonly editing: boolean[] = [];
  readonly touch = signal(false);
  readonly saving = signal(false);
}

describe('HourColumn, its saved times', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    installTestScreen();
    TestBed.configureTestingModule({ imports: [Host], providers: [provideI18n()] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function render(times: Partial<DayTimes> = {}): Promise<void> {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.times.set({ ...NO_TIMES, ...times });
    await fixture.whenStable();
  }

  function host(): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector('app-hour-column')!;
  }

  function elsewhere(): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.elsewhere')!;
  }

  function hours(): HTMLButtonElement[] {
    return [...host().querySelectorAll<HTMLButtonElement>('button.time')];
  }

  function hour(time: string): HTMLButtonElement {
    const found = hours().find((each) => each.textContent.trim() === time);
    if (!found) throw new Error(`No hour shows ${time}`);
    return found;
  }

  function rowOf(time: string): HTMLElement {
    return hour(time).parentElement!;
  }

  function rowsWith(name: string): string[] {
    return hours()
      .filter((each) => each.parentElement?.classList.contains(name))
      .map((each) => each.textContent.trim());
  }

  function pressed(): string[] {
    return hours()
      .filter((each) => each.getAttribute('aria-pressed') === 'true')
      .map((each) => each.textContent.trim());
  }

  function plus(time: string): HTMLButtonElement {
    const found = rowOf(time).querySelector<HTMLButtonElement>('button.save');
    if (!found) throw new Error(`The hour ${time} has no "+"`);
    return found;
  }

  function pluses(): HTMLButtonElement[] {
    return [...host().querySelectorAll<HTMLButtonElement>('button.save')];
  }

  function arrow(name: string): HTMLButtonElement {
    const found = [...host().querySelectorAll<HTMLButtonElement>('button.quarter')].find(
      (each) => each.getAttribute('aria-label') === name,
    );
    if (!found) throw new Error(`No arrow is named ${name}`);
    return found;
  }

  function pills(): HTMLButtonElement[] {
    return [...host().querySelectorAll<HTMLButtonElement>('app-saved-pills button.pill-view')];
  }

  function read(): string[] {
    return pills().map((each) => each.querySelector('.label')!.textContent.trim());
  }

  function pill(reading: string): HTMLButtonElement {
    const found = pills()[read().indexOf(reading)];
    if (!found) throw new Error(`No pill reads ${reading}`);
    return found;
  }

  function minus(reading: string): HTMLButtonElement | null {
    return pill(reading).parentElement!.querySelector<HTMLButtonElement>('button.remove');
  }

  function model(): DayTimes {
    return fixture.componentInstance.times();
  }

  async function click(target: HTMLElement): Promise<void> {
    target.click();
    await fixture.whenStable();
  }

  /** The press of a mouse or of a finger, which a "+" tells from the keyboard's. */
  async function pointerClick(target: HTMLElement): Promise<void> {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await fixture.whenStable();
  }

  async function pointer(
    target: EventTarget,
    type: string,
    pointerType = 'mouse',
    buttons = 0,
  ): Promise<void> {
    const event = new PointerEvent(type, { pointerType, buttons });
    target.dispatchEvent(event);
    await fixture.whenStable();
  }

  async function over(time: string, pointerType = 'mouse'): Promise<void> {
    await pointer(rowOf(time), 'pointerenter', pointerType);
  }

  async function key(
    name: string,
    target: Element | null = document.activeElement,
  ): Promise<boolean> {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    target?.dispatchEvent(event);
    await fixture.whenStable();
    return event.defaultPrevented;
  }

  async function shiftEnter(time: string): Promise<void> {
    hour(time).focus();
    hour(time).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }),
    );
    await fixture.whenStable();
  }

  function heard(): string {
    return host().querySelector('[role="status"]')!.textContent.trim();
  }

  describe('on its hours', () => {
    it('shows a saved time as a pale band on its free hours, one band along a range', async () => {
      await render({ marked: [at('11:00')], saved: [range('10:00', '12:15'), at('12:00')] });

      expect(rowsWith('saved')).toEqual(['10:00', '12:00']);
      expect(rowsWith('joined')).toEqual([]);
      expect(pressed()).toEqual(['11:00']);
    });

    it('leaves a time marked on a saved band as far from the band above it as from the band under it', async () => {
      await render({ marked: [at('14:00')], saved: [range('13:00', '16:00')] });

      expect(rowsWith('saved')).toEqual(['13:00', '15:00', '16:00']);
      expect(rowsWith('joined')).toEqual(['15:00']);
    });

    it('leaves a range being drawn on a saved band as far from the band above it as from the band under it', async () => {
      await render({ saved: [range('09:00', '14:00')] });

      await shiftEnter('11:00');
      await key('ArrowDown');

      expect(rowsWith('saved')).toEqual(['9:00', '10:00', '13:00', '14:00']);
      expect(rowsWith('joined')).toEqual(['9:00', '13:00']);
    });

    it('leaves a saved time being edited on a saved band as far from the band above it as from the band under it', async () => {
      await render({ saved: [range('09:00', '14:00'), at('11:00')] });

      await click(pill('11:00'));

      expect(rowsWith('edited')).toEqual(['11:00']);
      expect(rowsWith('joined')).toEqual(['9:00', '12:00', '13:00']);
    });

    it('joins the hours of each saved range, and not two saved times that only touch', async () => {
      await render({ saved: [range('09:00', '10:00'), range('10:00', '11:00'), at('12:00')] });

      expect(rowsWith('saved')).toEqual(['9:00', '10:00', '11:00', '12:00']);
      expect(rowsWith('joined')).toEqual(['9:00', '10:00']);
    });

    it('carries the band of a saved range through the free hours between its ends', async () => {
      await render({ saved: [range('10:00', '13:00')] });

      expect(rowsWith('saved')).toEqual(['10:00', '11:00', '12:00', '13:00']);
      expect(rowsWith('joined')).toEqual(['10:00', '11:00', '12:00']);
    });

    it('is not grey with a saved time and no marked one', async () => {
      await render({ saved: [at('18:00')] });

      expect(host().querySelector('.hours')!.classList).not.toContain('empty');
    });
  });

  describe('the "+" of a marked time', () => {
    it('is on its hour, or on the last hour of its range, named after what it saves', async () => {
      await render({ marked: [range('10:00', '13:15'), at('18:15')] });

      expect(pluses()).toEqual([plus('13:15'), plus('18:15')]);
      expect(plus('13:15').getAttribute('aria-label')).toBe('Guardar el rango de 10:00 a 13:15');
      expect(plus('13:15').title).toBe('Guardar este rango de horas');
      expect(plus('18:15').getAttribute('aria-label')).toBe('Guardar la hora 18:15');
      expect(plus('18:15').title).toBe('Guardar esta hora');
    });

    it('is not shown under the mouse that has just marked its time, whose press does nothing', async () => {
      await render();

      await over('18:00');
      await click(hour('18:00'));
      expect(plus('18:00').classList).not.toContain('offered');
      await pointerClick(plus('18:00'));

      expect(pressed()).toEqual(['18:00']);
      expect(model().saved).toEqual([]);
    });

    it('is shown once the mouse comes back to its time, and its press saves the time', async () => {
      await render({ saved: [at('20:00')] });
      await over('18:00');
      await click(hour('18:00'));

      await pointer(rowOf('18:00'), 'pointerleave');
      await over('18:00');
      expect(plus('18:00').classList).toContain('offered');
      await pointerClick(plus('18:00'));

      expect(model()).toEqual({ marked: [], saved: [at('18:00'), at('20:00')] });
      expect(read()).toEqual(['18:00', '20:00']);
      expect(document.activeElement).toBe(hour('18:00'));
    });

    it.each([
      ['another change of the times', () => click(hour('16:00'))],
      ['the mouse is on an hour', () => over('12:00')],
      ['the mouse is on a saved time', () => pointer(pill('20:00').parentElement!, 'pointerenter')],
      ['a saved time is edited', () => click(pill('20:00'))],
      ['a range is begun', () => shiftEnter('16:00')],
    ])('turns its time into a saved one at once, until %s', async (_, next) => {
      const atOnce = (): boolean => host().classList.contains('just-saved');
      await render({ marked: [at('11:00')], saved: [at('20:00')] });
      await click(hour('15:00'));
      expect(atOnce()).toBe(false);

      await click(plus('11:00'));
      expect(atOnce()).toBe(true);
      await next();

      expect(atOnce()).toBe(false);
    });

    it('is hidden again once the mouse leaves its time', async () => {
      await render({ marked: [at('18:00')] });
      await over('18:00');
      expect(plus('18:00').classList).toContain('offered');

      await pointer(rowOf('18:00'), 'pointerleave');

      expect(plus('18:00').classList).not.toContain('offered');
    });

    it('is shown from any hour of its range, and from another hour of the range just changed', async () => {
      await render({ marked: [range('10:00', '12:00'), at('18:00')] });

      await over('11');
      expect(pluses().map((each) => each.classList.contains('offered'))).toEqual([true, false]);

      await over('12:00');
      await click(arrow('12:00, quince minutos después'));
      expect(plus('12:15').classList).not.toContain('offered');
      await over('10:00');
      expect(plus('12:15').classList).toContain('offered');
    });

    it('is not shown by a finger that touches its time', async () => {
      await render({ marked: [at('18:00')] });

      await over('18:00', 'touch');

      expect(plus('18:00').classList).not.toContain('offered');
    });

    it('is shown on every marked time while the page says so, and a press saves', async () => {
      await render({ marked: [range('10:00', '12:00'), at('18:00')] });

      fixture.componentInstance.saving.set(true);
      await fixture.whenStable();
      expect(pluses().every((each) => each.classList.contains('offered'))).toBe(true);
      expect(host().classList).toContain('saving');
      await pointerClick(plus('12:00'));

      expect(model()).toEqual({ marked: [at('18:00')], saved: [range('10:00', '12:00')] });
    });

    it('is reached with Tab from its time only, and the keyboard’s press always saves', async () => {
      await render({ marked: [range('10:00', '12:00'), at('18:00')] });
      hour('9:00').focus();
      await fixture.whenStable();
      expect(pluses().map((each) => each.tabIndex)).toEqual([-1, -1]);

      hour('10:00').focus();
      await fixture.whenStable();
      expect(pluses().map((each) => each.tabIndex)).toEqual([0, -1]);
      expect(plus('12:00').classList).toContain('reachable');
      plus('12:00').focus();
      await click(plus('12:00'));

      expect(model()).toEqual({ marked: [at('18:00')], saved: [range('10:00', '12:00')] });
      expect(document.activeElement).toBe(hour('12:00'));
    });

    it('is not there while a range is being made, nor while a saved time is edited', async () => {
      await render({ marked: [at('18:00')], saved: [at('20:00')] });

      hour('18:00').focus();
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }),
      );
      await fixture.whenStable();
      expect(pluses()).toEqual([]);

      await key('Escape');
      expect(pluses()).toHaveLength(1);
      await click(pill('20:00'));
      expect(pluses()).toEqual([]);
    });
  });

  describe('a marked time under the mouse', () => {
    it('lights up whole from any of its hours, and goes out as the mouse leaves', async () => {
      await render({ marked: [range('10:00', '12:00'), at('18:00')] });

      await over('11');
      expect(rowsWith('lit')).toEqual(['10:00', '11', '12:00']);

      await pointer(rowOf('11'), 'pointerleave');
      await over('18:00');
      expect(rowsWith('lit')).toEqual(['18:00']);

      await pointer(rowOf('18:00'), 'pointerleave');
      expect(rowsWith('lit')).toEqual([]);
    });

    it('does not light up under a mouse that comes with its button held, until it is released anywhere', async () => {
      await render({ marked: [at('18:00'), at('19:00')] });
      expect(host().classList).not.toContain('quiet');

      await pointer(rowOf('18:00'), 'pointerenter', 'mouse', 1);
      expect(rowsWith('lit')).toEqual([]);
      expect(plus('18:00').classList).not.toContain('offered');
      expect(host().classList).toContain('quiet');

      await pointer(document, 'pointerup');
      expect(rowsWith('lit')).toEqual(['18:00']);
      expect(plus('18:00').classList).toContain('offered');
      expect(host().classList).not.toContain('quiet');
    });

    it('lights up under a mouse that comes with no button held, after one that came with it', async () => {
      await render({ marked: [at('18:00'), at('19:00')] });
      await pointer(rowOf('18:00'), 'pointerenter', 'mouse', 1);

      await pointer(rowOf('18:00'), 'pointerleave');
      await over('19:00');

      expect(rowsWith('lit')).toEqual(['19:00']);
    });

    it('does not light up under a finger', async () => {
      await render({ marked: [at('18:00')] });

      await over('18:00', 'touch');

      expect(rowsWith('lit')).toEqual([]);
    });

    it('does not light up while a range is being made, and does once it is let go', async () => {
      await render({ marked: [at('18:00')] });
      await shiftEnter('10:00');

      await over('18:00');
      expect(rowsWith('lit')).toEqual([]);
      expect(host().classList).toContain('quiet');

      await key('Escape');
      expect(rowsWith('lit')).toEqual(['18:00']);
      expect(host().classList).not.toContain('quiet');
    });

    it('does not light up under a press made off the column after one on it that was never released', async () => {
      await render({ marked: [at('18:00')] });
      rowOf('18:00').dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', buttons: 1 }),
      );
      elsewhere().dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', buttons: 1 }),
      );

      await pointer(rowOf('18:00'), 'pointerenter', 'mouse', 1);

      expect(rowsWith('lit')).toEqual([]);
      expect(host().classList).toContain('quiet');
    });

    it('keeps the "+" of a time pressed on it while the mouse slips off its hour and back', async () => {
      await render({ marked: [at('18:00')] });
      await over('18:00');

      plus('18:00').dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', buttons: 1 }),
      );
      await pointer(rowOf('18:00'), 'pointerleave');
      await pointer(rowOf('19:00'), 'pointerenter', 'mouse', 1);
      await pointer(rowOf('19:00'), 'pointerleave');
      await pointer(rowOf('18:00'), 'pointerenter', 'mouse', 1);

      expect(plus('18:00').classList).toContain('offered');
    });

    it('is not the saved time being edited, nor a marked time from under its hours', async () => {
      await render({ marked: [range('12:00', '14:00')], saved: [range('10:00', '12:00')] });
      await click(pill('10:00→12:00'));

      await over('12:00');
      expect(rowsWith('lit')).toEqual([]);

      await pointer(rowOf('12:00'), 'pointerleave');
      await over('13');
      expect(rowsWith('lit')).toEqual(['13', '14:00']);
    });
  });

  describe('its pills', () => {
    it('are not there without a saved time', async () => {
      await render({ marked: [at('18:00')] });

      expect(host().querySelector('app-saved-pills')).toBeNull();
    });

    it('read each saved time under the list, and screen readers hear a range in words', async () => {
      await render({ saved: [at('09:15'), range('10:00', '13:15')] });

      expect(read()).toEqual(['9:15', '10:00→13:15']);
      expect(pills().map((each) => each.querySelector('.visually-hidden')!.textContent)).toEqual([
        '9:15',
        'de 10:00 a 13:15',
      ]);
      expect(pills().every((each) => each.querySelector('.label[aria-hidden="true"]'))).toBe(true);
      expect(host().querySelector('app-saved-pills')!.classList).toContain('stacked');
    });

    it('have a "−" each, named after the time it deletes', async () => {
      await render({ saved: [at('09:15'), range('10:00', '13:15')] });

      expect(minus('9:15')!.title).toBe('Eliminar esta hora');
      expect(minus('9:15')!.getAttribute('aria-label')).toBe('Eliminar la hora 9:15');
      expect(minus('10:00→13:15')!.title).toBe('Eliminar este rango de horas');
      expect(minus('10:00→13:15')!.getAttribute('aria-label')).toBe(
        'Eliminar el rango de 10:00 a 13:15',
      );
    });

    it('delete a saved time with its "−", what is marked on its hours staying', async () => {
      await render({ marked: [at('10:00')], saved: [at('09:15'), range('10:00', '13:15')] });

      await click(minus('10:00→13:15')!);

      expect(model()).toEqual({ marked: [at('10:00')], saved: [at('09:15')] });
      expect(read()).toEqual(['9:15']);
    });

    it('give the focus back to the hours when the last one is deleted', async () => {
      await render({ saved: [at('09:15')] });
      hour('14:00').focus();
      minus('9:15')!.focus();

      await click(minus('9:15')!);

      expect(model().saved).toEqual([]);
      expect(document.activeElement).toBe(hour('14:00'));
    });

    it('keep the focus among themselves when one of several is deleted, never through the hours', async () => {
      await render({ saved: [at('09:15'), at('18:00')] });
      let onTheHours = 0;
      host()
        .querySelector('.hours')!
        .addEventListener('focusin', () => {
          onTheHours += 1;
        });
      minus('9:15')!.focus();

      await click(minus('9:15')!);

      expect(document.activeElement).toBe(pill('18:00'));
      expect(onTheHours).toBe(0);
    });

    it('are told a device has no mouse: the "−" is only on the pill pressed, and deletes it', async () => {
      await render({ saved: [at('09:15'), at('18:00')] });
      fixture.componentInstance.touch.set(true);
      await fixture.whenStable();
      expect(minus('9:15')).toBeNull();

      await click(pill('9:15'));
      expect(minus('18:00')).toBeNull();
      await click(minus('9:15')!);

      expect(model().saved).toEqual([at('18:00')]);
      expect(rowsWith('edited')).toEqual([]);
    });

    it('outline a saved time on its hours while the mouse is over its pill', async () => {
      await render({ saved: [at('09:15'), range('10:00', '13:15')] });
      const frames = (): HTMLElement[] => [...host().querySelectorAll<HTMLElement>('.frame')];
      expect(frames()).toEqual([]);

      await pointer(pill('10:00→13:15').parentElement!, 'pointerenter');
      expect(frames()).toHaveLength(1);
      expect(frames()[0]!.parentElement).toBe(rowOf('10:00'));
      expect(frames()[0]!.style.getPropertyValue('--n')).toBe('4');

      await pointer(pill('10:00→13:15').parentElement!, 'pointerleave');
      expect(frames()).toEqual([]);
    });

    it('outline a saved time on the hours of a range being drawn over it', async () => {
      await render({ saved: [range('10:00', '13:15')] });
      await pointer(pill('10:00→13:15').parentElement!, 'pointerenter');

      await shiftEnter('10:00');
      await key('ArrowDown');

      const frames = [...host().querySelectorAll<HTMLElement>('.frame')];
      expect(rowsWith('drag-anchor')).toEqual(['10:00']);
      expect(frames).toHaveLength(1);
      expect(frames[0]!.parentElement).toBe(rowOf('10:00'));
      expect(frames[0]!.style.getPropertyValue('--n')).toBe('4');
    });

    it('outline nothing once the saved time under the mouse is deleted with its "−"', async () => {
      await render({ saved: [at('09:15'), range('10:00', '13:15')] });
      await pointer(pill('10:00→13:15').parentElement!, 'pointerenter');
      expect(host().querySelectorAll('.frame')).toHaveLength(1);

      await click(minus('10:00→13:15')!);

      expect(read()).toEqual(['9:15']);
      expect(host().querySelector('.frame')).toBeNull();
    });

    it('outline nothing once the saved time under the mouse is no longer one of the day’s', async () => {
      await render({ saved: [at('09:15'), range('10:00', '13:15')] });
      await pointer(pill('10:00→13:15').parentElement!, 'pointerenter');

      fixture.componentInstance.times.set({ marked: [], saved: [range('10:00', '13:15')] });
      await fixture.whenStable();

      expect(read()).toEqual(['10:00→13:15']);
      expect(host().querySelector('.frame')).toBeNull();
    });

    it('have no "−" and outline no time while a saved time of another column is edited', async () => {
      await render({ saved: [at('09:15'), at('18:00')] });
      expect(minus('18:00')).not.toBeNull();

      fixture.componentInstance.editedElsewhere.set(true);
      await pointer(pill('18:00').parentElement!, 'pointerenter');

      expect(host().querySelectorAll('button.remove')).toHaveLength(0);
      expect(host().querySelector('.frame')).toBeNull();

      fixture.componentInstance.editedElsewhere.set(false);
      await fixture.whenStable();
      expect(minus('18:00')).not.toBeNull();
      expect(host().querySelectorAll('.frame')).toHaveLength(1);
    });

    it('say when a saved time begins to be edited and when its edit ends, and nothing before', async () => {
      await render({ saved: [at('09:15'), at('18:00')] });
      const said = fixture.componentInstance.editing;
      expect(said).toEqual([]);

      await click(pill('9:15'));
      expect(said).toEqual([true]);

      await click(pill('18:00'));
      expect(said).toEqual([true]);

      await click(pill('18:00'));
      expect(said).toEqual([true, false]);
    });

    it('outline no saved time while one is edited', async () => {
      await render({ saved: [at('09:15'), at('18:00')] });

      await click(pill('9:15'));
      await pointer(pill('18:00').parentElement!, 'pointerenter');

      expect(host().querySelector('.frame')).toBeNull();
    });
  });

  describe('a saved time being edited', () => {
    const SAVED: DayTimes = { marked: [], saved: [range('10:00', '12:00'), at('18:00')] };

    it('starts with a press on its pill: its hours show it with its minutes and arrows', async () => {
      await render({ marked: [at('11:00')], saved: [range('10:00', '12:15')] });

      await click(pill('10:00→12:15'));

      expect(pill('10:00→12:15').getAttribute('aria-pressed')).toBe('true');
      expect(rowsWith('edited')).toEqual(['10:00', '11', '12:15']);
      expect([...rowOf('10:00').classList].sort()).toEqual(['edited', 'marked', 'row', 'start']);
      expect([...rowOf('12:15').classList].sort()).toEqual(['edited', 'end', 'marked', 'row']);
      expect(hour('12:15').getAttribute('aria-label')).toBe('12:15, rango de 10:00 a 12:15');
      // What is marked under it is not shown meanwhile, nor counted as pressed.
      expect(pressed()).toEqual([]);
      expect(arrow('12:15, quince minutos antes')).toBeTruthy();
    });

    it('moves by quarters with its arrows: its pill reads it at once, the day’s times wait', async () => {
      await render(SAVED);
      await click(pill('10:00→12:00'));

      await click(arrow('12:00, quince minutos después'));
      await click(arrow('10:00, quince minutos después'));

      expect(read()).toEqual(['10:15→12:15', '18:00']);
      expect(hour('10:15')).toBeTruthy();
      expect(model()).toEqual(SAVED);
    });

    it('ends with another press on its pill: the time is saved as edited, in its place', async () => {
      await render({ marked: [], saved: [at('10:00'), at('10:45'), at('18:00')] });
      await click(pill('10:00'));
      await click(arrow('10:00, quince minutos después'));
      await click(arrow('10:15, quince minutos después'));
      await click(arrow('10:30, quince minutos después'));
      expect(read()).toEqual(['10:45', '10:45', '18:00']);

      await click(pill('10:45'));

      expect(model().saved).toEqual([at('10:45'), at('18:00')]);
      expect(rowsWith('edited')).toEqual([]);
      expect(pills().some((each) => each.getAttribute('aria-pressed') === 'true')).toBe(false);
    });

    it('greys an arrow where its hour ends, and its press leaves the edit', async () => {
      await render(SAVED);
      await click(pill('18:00'));

      const earlier = arrow('18:00, quince minutos antes');
      expect(earlier.getAttribute('aria-disabled')).toBe('true');
      expect(arrow('18:00, quince minutos después').getAttribute('aria-disabled')).toBe('false');
      await click(earlier);

      expect(read()).toEqual(['10:00→12:00', '18:00']);
      expect(rowsWith('edited')).toEqual(['18:00']);
    });

    it('greys the arrows that would make one option more when the event takes no more', async () => {
      await render({ marked: [at('18:00')], saved: [at('18:00')] });
      fixture.componentInstance.full.set(true);
      await click(pill('18:00'));

      expect(arrow('18:00, quince minutos después').getAttribute('aria-disabled')).toBe('true');
    });

    it('leaves the arrows of the marked times as they were', async () => {
      await render({ marked: [at('09:00')], saved: [at('18:00')] });

      await click(pill('18:00'));

      expect(arrow('9:00, quince minutos antes').getAttribute('aria-disabled')).toBe('true');
      expect(arrow('9:00, quince minutos después').getAttribute('aria-disabled')).toBe('false');
    });

    it('is not touched by a press on one of its hours', async () => {
      await render(SAVED);
      await click(pill('10:00→12:00'));

      await click(hour('11'));

      expect(rowsWith('edited')).toEqual(['10:00', '11', '12:00']);
      expect(model()).toEqual(SAVED);
    });

    it('is not touched by Shift+Enter on one of its hours, which is not held', async () => {
      await render(SAVED);
      await click(pill('10:00→12:00'));
      await click(arrow('12:00, quince minutos después'));

      await shiftEnter('10:00');

      expect(heard()).toBe('');
      expect(rowsWith('edited')).toEqual(['10:00', '11', '12:15']);
      expect(model()).toEqual(SAVED);
    });

    it('ends with Shift+Enter on another hour, which is held all the same', async () => {
      await render(SAVED);
      await click(pill('18:00'));
      await click(arrow('18:00, quince minutos después'));

      await shiftEnter('9:00');

      expect(model().saved).toEqual([range('10:00', '12:00'), at('18:15')]);
      expect(rowsWith('edited')).toEqual([]);
      expect(heard()).toBe('Elige la última hora del rango.');
    });

    it('ends with a press on another hour, which is marked all the same', async () => {
      await render({ marked: [], saved: [at('18:00'), at('18:15')] });
      await click(pill('18:15'));
      await click(arrow('18:15, quince minutos antes'));

      await click(hour('9:00'));

      expect(model()).toEqual({ marked: [at('09:00')], saved: [at('18:00')] });
      expect(rowsWith('edited')).toEqual([]);
    });

    it('ends with the arrow of a marked time, which moves all the same', async () => {
      await render({ marked: [at('09:00')], saved: [at('18:00')] });
      await click(pill('18:00'));
      await click(arrow('18:00, quince minutos después'));

      await click(arrow('9:00, quince minutos después'));

      expect(model()).toEqual({ marked: [at('09:15')], saved: [at('18:15')] });
    });

    it('gives way to the edit of another saved time', async () => {
      await render(SAVED);
      await click(pill('18:00'));
      await click(arrow('18:00, quince minutos después'));

      await click(pill('10:00→12:00'));

      expect(model().saved).toEqual([range('10:00', '12:00'), at('18:15')]);
      expect(rowsWith('edited')).toEqual(['10:00', '11', '12:00']);
    });

    it('is undone by Escape, wherever the focus is', async () => {
      await render(SAVED);
      await click(pill('18:00'));
      await click(arrow('18:00, quince minutos después'));

      await key('Escape', document.body);

      expect(model()).toEqual(SAVED);
      expect(read()).toEqual(['10:00→12:00', '18:00']);
      expect(rowsWith('edited')).toEqual([]);
    });

    it('ends with a click anywhere else on the page, and not on what scrolls its hours', async () => {
      await render(SAVED);
      await click(pill('18:00'));
      await click(arrow('18:00, quince minutos después'));

      await click(host().querySelector<HTMLButtonElement>('button.fold')!);
      expect(rowsWith('edited')).toEqual(['18:15']);
      await click(elsewhere());

      expect(model().saved).toEqual([range('10:00', '12:00'), at('18:15')]);
      expect(rowsWith('edited')).toEqual([]);
    });

    it('ends as it was saved when it has not moved: its pill is pressed no more', async () => {
      await render(SAVED);
      await click(pill('18:00'));

      await click(elsewhere());

      expect(rowsWith('edited')).toEqual([]);
      expect(pills().some((each) => each.getAttribute('aria-pressed') === 'true')).toBe(false);
      expect(model()).toEqual(SAVED);
    });

    it('ends when the focus leaves the column, and not when it goes nowhere', async () => {
      await render(SAVED);
      pill('18:00').focus();
      await click(pill('18:00'));
      await click(arrow('18:00, quince minutos después'));

      pill('18:15').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await fixture.whenStable();
      expect(rowsWith('edited')).toEqual(['18:15']);
      elsewhere().focus();
      await fixture.whenStable();

      expect(model().saved).toEqual([range('10:00', '12:00'), at('18:15')]);
      expect(rowsWith('edited')).toEqual([]);
    });

    it('moves with → and ← on an hour that is one of its ends', async () => {
      await render(SAVED);
      await click(pill('10:00→12:00'));

      hour('12:00').focus();
      await key('ArrowRight');
      await key('ArrowRight');
      await key('ArrowLeft');

      expect(read()).toEqual(['10:00→12:15', '18:00']);
      expect(model()).toEqual(SAVED);
    });

    it('moves with → and ← on its pill when it is a time of its own', async () => {
      await render(SAVED);
      pill('18:00').focus();
      await click(pill('18:00'));

      await key('ArrowRight');
      await key('ArrowRight');
      await key('ArrowLeft');
      expect(read()).toEqual(['10:00→12:00', '18:15']);

      // A range has two ends: each is moved on its hour, and another pill moves nothing.
      pill('10:00→12:00').focus();
      await key('ArrowRight');
      expect(read()).toEqual(['10:00→12:00', '18:15']);
    });

    it('keeps → and ← from the browser on its pill, and only while it is being edited', async () => {
      await render(SAVED);
      pill('18:00').focus();
      expect(await key('ArrowRight')).toBe(false);
      expect(read()).toEqual(['10:00→12:00', '18:00']);

      await click(pill('18:00'));

      expect(await key('ArrowRight')).toBe(true);
      expect(await key('ArrowLeft')).toBe(true);
    });

    it('leaves → and ← to the browser on its pill when it is a range, and moves neither end', async () => {
      await render(SAVED);
      pill('10:00→12:00').focus();
      await click(pill('10:00→12:00'));

      expect(await key('ArrowRight')).toBe(false);
      expect(await key('ArrowLeft')).toBe(false);

      expect(read()).toEqual(['10:00→12:00', '18:00']);
    });

    it('leaves the focus on its pill, with its "−", when a press on the pill ends it', async () => {
      await render({ marked: [], saved: [at('09:00'), at('09:15')] });
      pill('9:00').focus();
      await click(pill('9:00'));
      await key('ArrowRight');
      await key('ArrowRight');
      // Past the other saved time, and still in the place it had while it is edited.
      expect(read()).toEqual(['9:30', '9:15']);

      await click(pill('9:30'));

      expect(read()).toEqual(['9:15', '9:30']);
      expect(document.activeElement).toBe(pill('9:30'));
      expect(minus('9:30')).not.toBeNull();
    });

    it('leaves the focus on the pill of the saved time it has become like', async () => {
      await render({ marked: [], saved: [at('09:00'), at('09:15'), at('09:30')] });
      pill('9:00').focus();
      await click(pill('9:00'));
      await key('ArrowRight');
      await key('ArrowRight');
      expect(read()).toEqual(['9:30', '9:15', '9:30']);

      await click(pills()[0]!);

      expect(read()).toEqual(['9:15', '9:30']);
      expect(document.activeElement).toBe(pill('9:30'));
      expect(minus('9:30')).not.toBeNull();
    });

    it('leaves the focus on another pill when the press on that one ends it', async () => {
      await render({ marked: [], saved: [at('09:00'), at('18:00')] });
      pill('9:00').focus();
      await click(pill('9:00'));
      await key('ArrowRight');

      pill('18:00').focus();
      await click(pill('18:00'));

      expect(read()).toEqual(['9:15', '18:00']);
      expect(document.activeElement).toBe(pill('18:00'));
    });

    describe('under a drag of the mouse', () => {
      function drag(target: EventTarget, type: string, hourOfDay: number): void {
        const event = new PointerEvent(type, {
          bubbles: true,
          clientX: 140,
          clientY: 100 + hourOfDay * (ROW + GAP) + ROW / 2,
          buttons: type === 'pointerup' ? 0 : 1,
          pointerType: 'mouse',
          pointerId: 1,
        });
        target.dispatchEvent(event);
      }

      function layOut(): void {
        const list = host().querySelector<HTMLElement>('.hours')!;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
          this: HTMLElement,
        ) {
          if (this === list) return { top: 100, bottom: 100 + 24 * (ROW + GAP) } as DOMRect;
          const index = Math.max(Array.from(list.children).indexOf(this), 0);
          const start = 100 + index * (ROW + GAP);
          return { top: start, bottom: start + ROW, left: 110, width: 70, height: ROW } as DOMRect;
        });
      }

      async function dragged(from: string, fromHour: number, to: number): Promise<void> {
        layOut();
        drag(hour(from), 'pointerdown', fromHour);
        drag(document, 'pointermove', to);
        await fixture.whenStable();
        drag(document, 'pointerup', to);
        await fixture.whenStable();
      }

      it('leaves no "+" shown on the range it makes until the mouse goes to another hour', async () => {
        await render();
        layOut();
        drag(hour('14:00'), 'pointerdown', 14);
        drag(document, 'pointermove', 15);
        await fixture.whenStable();
        await pointer(rowOf('15:00'), 'pointerenter', 'mouse', 1);
        // The list scrolls under a still mouse: 16 comes under it before its pointerenter.
        drag(document, 'pointermove', 16);
        await fixture.whenStable();
        drag(document, 'pointerup', 16);
        await fixture.whenStable();

        await over('16:00');
        expect(plus('16:00').classList).not.toContain('offered');
        await over('15');

        expect(plus('16:00').classList).toContain('offered');
      });

      it('offers the "+" of the range it makes to a mouse that left the column before the release and comes back', async () => {
        await render();
        layOut();
        drag(hour('14:00'), 'pointerdown', 14);
        drag(document, 'pointermove', 16);
        await fixture.whenStable();
        await pointer(rowOf('16:00'), 'pointerenter', 'mouse', 1);
        await pointer(rowOf('16:00'), 'pointerleave');
        drag(document, 'pointerup', 16);
        await fixture.whenStable();

        await over('16:00');

        expect(plus('16:00').classList).toContain('offered');
      });

      it('lights the range it makes under the mouse as soon as it is released', async () => {
        await render();
        layOut();
        drag(hour('14:00'), 'pointerdown', 14);
        drag(document, 'pointermove', 16);
        await fixture.whenStable();
        await pointer(rowOf('16:00'), 'pointerenter', 'mouse', 1);

        drag(document, 'pointerup', 16);
        await fixture.whenStable();

        expect(rowsWith('lit')).toEqual(['14:00', '15', '16:00']);
      });

      it('ends from another hour, where the range is made all the same', async () => {
        await render(SAVED);
        await click(pill('18:00'));
        await click(arrow('18:00, quince minutos después'));

        await dragged('14:00', 14, 16);

        expect(model()).toEqual({
          marked: [range('14:00', '16:00')],
          saved: [range('10:00', '12:00'), at('18:15')],
        });
        expect(rowsWith('edited')).toEqual([]);
      });

      it('goes on from one of its hours, where nothing is drawn', async () => {
        await render(SAVED);
        await click(pill('10:00→12:00'));

        layOut();
        drag(hour('12:00'), 'pointerdown', 12);
        drag(document, 'pointermove', 14);
        await fixture.whenStable();
        expect(host().querySelector('.drag-anchor, .drag-way, .drag-reached')).toBeNull();
        drag(document, 'pointerup', 14);
        await fixture.whenStable();

        expect(model()).toEqual(SAVED);
        expect(rowsWith('edited')).toEqual(['10:00', '11', '12:00']);
      });
    });

    it('lets go of the hour held for a range', async () => {
      await render({ marked: [], saved: [at('18:00')] });
      hour('9:00').focus();
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }),
      );
      await fixture.whenStable();

      await click(pill('18:00'));
      await click(hour('11:00'));

      expect(model().marked).toEqual([at('11:00')]);
    });

    it('is over when its saved time is no longer one of the day’s', async () => {
      await render(SAVED);
      await click(pill('18:00'));

      fixture.componentInstance.times.set({ marked: [], saved: [at('18:00')] });
      await fixture.whenStable();

      expect(rowsWith('edited')).toEqual([]);
      expect(pills().some((each) => each.getAttribute('aria-pressed') === 'true')).toBe(false);
    });

    describe('brought into sight', () => {
      function laidOut(): { list: HTMLElement; scrolls: ScrollToOptions[] } {
        const list = host().querySelector<HTMLElement>('.hours')!;
        const top = 100;
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
          this: HTMLElement,
        ) {
          const index = Array.from(list.children).indexOf(this);
          return index === -1 ? 0 : top + index * (ROW + GAP);
        });
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
          this: HTMLElement,
        ) {
          const index = Array.from(list.children).indexOf(this);
          return index === -1 ? 0 : ROW;
        });
        Object.defineProperty(list, 'scrollHeight', { value: 24 * ROW + 23 * GAP });
        Object.defineProperty(list, 'clientHeight', { value: 9 * ROW + 8 * GAP });
        const scrolls: ScrollToOptions[] = [];
        list.scrollTo = ((options: ScrollToOptions) => {
          scrolls.push(options);
        }) as HTMLElement['scrollTo'];
        return { list, scrolls };
      }

      it('has its hours in sight, with the hour before them', async () => {
        await render(SAVED);
        const { scrolls } = laidOut();

        await click(pill('18:00'));

        // No further than it takes: 18:00 at the bottom of the list, 17:00 over it.
        expect(scrolls.map((each) => each.top)).toEqual([
          18 * (ROW + GAP) + ROW - (9 * ROW + 8 * GAP),
        ]);
      });

      it('has the last hour of a range at the bottom of the list when it is below', async () => {
        await render({ saved: [range('17:00', '19:15')] });
        const { scrolls } = laidOut();

        await click(pill('17:00→19:15'));

        expect(scrolls.map((each) => each.top)).toEqual([
          19 * (ROW + GAP) + ROW - (9 * ROW + 8 * GAP),
        ]);
      });

      it('has the hour before its first one at the top of the list when it is above', async () => {
        await render(SAVED);
        const { list, scrolls } = laidOut();
        list.scrollTop = 14 * (ROW + GAP);

        await click(pill('10:00→12:00'));

        expect(scrolls.map((each) => each.top)).toEqual([9 * (ROW + GAP)]);
      });
    });
  });
});
