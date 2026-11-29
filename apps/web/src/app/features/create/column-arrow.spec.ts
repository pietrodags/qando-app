import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from '../../shared/ui/hold-repeat';
import { ColumnArrow } from './column-arrow';
import arrowStyles from './column-arrow.scss' with { loader: 'text' };

const CHEVRON_LEFT = 'M15.75 19.5 8.25 12l7.5-7.5';
const CHEVRON_RIGHT = 'm8.25 4.5 7.5 7.5-7.5 7.5';

@Component({
  imports: [ColumnArrow],
  template: `<app-column-arrow
      way="back"
      [(place)]="place"
      [places]="places()"
      label="Día anterior"
    /><app-column-arrow
      way="forward"
      [(place)]="place"
      [places]="places()"
      label="Día siguiente"
    />`,
})
class Host {
  readonly place = signal(0);
  readonly places = signal(3);
}

describe('ColumnArrow', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [Host] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function render(places: number, place: number): Promise<void> {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.places.set(places);
    fixture.componentInstance.place.set(place);
    await fixture.whenStable();
  }

  function arrows(): HTMLButtonElement[] {
    return [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
    ];
  }

  function arrow(way: 'back' | 'forward'): HTMLButtonElement {
    const found = arrows()[way === 'back' ? 0 : 1];
    if (!found) throw new Error(`No ${way} arrow`);
    return found;
  }

  function place(): number {
    return fixture.componentInstance.place();
  }

  async function press(way: 'back' | 'forward'): Promise<void> {
    arrow(way).click();
    await fixture.whenStable();
  }

  function fire(type: string, way: 'back' | 'forward', detail = 0): void {
    arrow(way).dispatchEvent(new MouseEvent(type, { bubbles: true, detail }));
    fixture.detectChanges();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(arrowStyles)).toEqual([]);
  });

  it('is named after its way and drawn as a chevron towards it', async () => {
    await render(3, 1);

    expect(arrows().map((each) => each.getAttribute('aria-label'))).toEqual([
      'Día anterior',
      'Día siguiente',
    ]);
    expect(arrows().map((each) => each.querySelector('path')?.getAttribute('d'))).toEqual([
      CHEVRON_LEFT,
      CHEVRON_RIGHT,
    ]);
    expect(arrows().map((each) => each.type)).toEqual(['button', 'button']);
  });

  it('moves the columns one place its way', async () => {
    await render(4, 1);

    await press('forward');
    expect(place()).toBe(2);

    await press('back');
    await press('back');
    expect(place()).toBe(0);
  });

  it('stays at the end of its way, off and faded, keeping the focus, and does nothing', async () => {
    await render(3, 0);

    expect(arrow('back').getAttribute('aria-disabled')).toBe('true');
    expect(arrow('back').disabled).toBe(false);
    expect(arrow('forward').hasAttribute('aria-disabled')).toBe(false);

    arrow('back').focus();
    await press('back');
    expect(place()).toBe(0);
    expect(document.activeElement).toBe(arrow('back'));

    fixture.componentInstance.place.set(2);
    await fixture.whenStable();

    expect(arrow('forward').getAttribute('aria-disabled')).toBe('true');
    expect(arrow('back').hasAttribute('aria-disabled')).toBe(false);

    await press('forward');
    expect(place()).toBe(2);
  });

  it('is not there when every column is on screen', async () => {
    await render(1, 0);

    expect(arrows()).toEqual([]);
  });

  it('goes on while held, a place as soon as it is pressed and another at each repeat, and stops at the end', async () => {
    await render(5, 0);
    vi.useFakeTimers();

    fire('pointerdown', 'forward');
    expect(place()).toBe(1);

    vi.advanceTimersByTime(REPEAT_DELAY_MS);
    fixture.detectChanges();
    expect(place()).toBe(2);

    vi.advanceTimersByTime(REPEAT_EVERY_MS * 6);
    fixture.detectChanges();
    expect(place()).toBe(4);

    fire('pointerup', 'forward');
    fire('click', 'forward', 1);
    expect(place()).toBe(4);

    fire('pointerdown', 'back');
    vi.advanceTimersByTime(REPEAT_DELAY_MS);
    fixture.detectChanges();
    fire('pointerup', 'back');
    fire('click', 'back', 1);
    expect(place()).toBe(2);
  });
});
