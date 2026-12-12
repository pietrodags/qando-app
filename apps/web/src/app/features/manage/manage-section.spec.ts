import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { ManageSection } from './manage-section';
import sectionStyles from './manage-section.scss' with { loader: 'text' };

@Component({
  imports: [ManageSection],
  template: `
    <app-manage-section heading="Enlaces" [(open)]="links">
      <p class="inside">Para votar</p>
    </app-manage-section>
    <app-manage-section heading="Emails"><p>Resumen del evento</p></app-manage-section>
  `,
})
class Host {
  readonly links = signal(false);
}

@Component({
  imports: [ManageSection],
  template: `
    <app-manage-section heading="Plazo de votación" [(open)]="open" [grows]="closed()">
      <p [attr.data-height]="closed() ? 40 : 80"></p>
    </app-manage-section>
  `,
})
class GrowingHost {
  readonly open = signal(true);
  readonly closed = signal(false);
}

describe('ManageSection', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  function section(index: number): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
      'app-manage-section',
    )[index]!;
  }

  function toggle(index: number): HTMLButtonElement {
    return section(index).querySelector<HTMLButtonElement>('h2 > button')!;
  }

  function body(index: number): HTMLElement {
    const id = toggle(index).getAttribute('aria-controls') ?? '';
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`[id="${id}"]`)!;
  }

  function press(index: number): void {
    toggle(index).click();
    fixture.detectChanges();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(sectionStyles)).toEqual([]);
  });

  it('heads itself with a button that names it, and starts closed', () => {
    expect(toggle(0).textContent.trim()).toBe('Enlaces');
    expect(toggle(0).type).toBe('button');
    expect(toggle(0).getAttribute('aria-expanded')).toBe('false');
    expect(toggle(0).querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(body(0).hidden).toBe(true);
    expect(body(0).textContent.trim()).toBe('Para votar');
    expect(body(1).hidden).toBe(true);
  });

  it('opens and closes when its heading is pressed, and says so', () => {
    press(1);

    expect(toggle(1).getAttribute('aria-expanded')).toBe('true');
    expect(body(1).hidden).toBe(false);
    expect(body(0).hidden).toBe(true);

    press(1);

    expect(toggle(1).getAttribute('aria-expanded')).toBe('false');
    expect(body(1).hidden).toBe(true);
  });

  it('opens when what holds it opens it, and tells it when the organizer closes it', () => {
    fixture.componentInstance.links.set(true);
    fixture.detectChanges();

    expect(toggle(0).getAttribute('aria-expanded')).toBe('true');
    expect(body(0).hidden).toBe(false);

    press(0);

    expect(fixture.componentInstance.links()).toBe(false);
    expect(body(0).hidden).toBe(true);
  });

  it('gives each section its own body', () => {
    expect(body(0)).not.toBe(body(1));
    expect(body(0).contains(section(0).querySelector('.inside'))).toBe(true);
    expect(section(0).contains(body(0))).toBe(true);
  });
});

describe('ManageSection, with motion', () => {
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let growing: ComponentFixture<GrowingHost>;

  beforeEach(async () => {
    installTestScreen();
    clock = installMotionClock();
    resizes = installResizeObserver();
    await TestBed.inject(Motion).load();
    growing = TestBed.createComponent(GrowingHost);
    await growing.whenStable();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  function growingSection(): HTMLElement {
    return (growing.nativeElement as HTMLElement).querySelector<HTMLElement>('app-manage-section')!;
  }

  function growingBody(): HTMLElement {
    const toggle = growingSection().querySelector('h2 > button')!;
    return growingSection().querySelector<HTMLElement>(
      `[id="${toggle.getAttribute('aria-controls') ?? ''}"]`,
    )!;
  }

  async function pressGrowing(): Promise<void> {
    growingSection().querySelector<HTMLButtonElement>('h2 > button')!.click();
    await growing.whenStable();
  }

  it('folds its body as it closes, and hides it once folded', async () => {
    await pressGrowing();
    clock.advance(200);

    expect(growingBody().hidden).toBe(false);
    expect(Number(growingBody().style.opacity)).toBeLessThan(1);

    clock.advance(200);
    expect(growingBody().hidden).toBe(true);
  });

  it('unfolds its body as it opens, from no height', async () => {
    await pressGrowing();
    clock.advance(400);

    await pressGrowing();

    expect(growingBody().hidden).toBe(false);
    expect(growingBody().style.height).toBe('0px');
    clock.advance(400);
    expect(growingBody().style.height).toBe('');
  });

  it('glides to its new height when what it grows by changes', async () => {
    // Not in `beforeEach`: GSAP cannot read the styles this stands in for (`getPropertyValue`
    // throws), and the tests above unfold.
    installHeights();
    resizes.draw();
    growing.componentInstance.closed.set(true);
    await growing.whenStable();
    clock.advance(200);

    const height = growingSection().getBoundingClientRect().height;
    expect(height).toBeLessThan(80);
    expect(height).toBeGreaterThan(40);

    clock.advance(200);
    expect(growingSection().getBoundingClientRect().height).toBe(40);
  });

  it('ends what it holds the room it keeps for shadows below its edge while it glides, never at the edge', async () => {
    installHeights();
    resizes.draw();
    growing.componentInstance.closed.set(true);
    await growing.whenStable();
    clock.advance(200);

    const box = growingSection().querySelector('.content')?.parentElement;
    const cut = [...growingSection().querySelectorAll<HTMLElement>('*')].filter(
      ({ style }) => style.clipPath !== '',
    );
    expect(cut).toEqual([box]);
    expect(box?.style.clipPath).toContain('var(--glide-overhang');
  });
});
