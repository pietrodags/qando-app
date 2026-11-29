import {
  ApplicationRef,
  Component,
  DestroyRef,
  EnvironmentInjector,
  type EnvironmentProviders,
  afterNextRender,
  createComponent,
  inject,
  provideEnvironmentInitializer,
  signal,
} from '@angular/core';
import { MOTION_CURVES, Motion, type MotionCurve } from '../shared/ui/motion';

/** Where the curve chosen is kept between visits. */
const STORED_CURVE = 'qando.dev.motionCurve';

const CURVE_NAMES: Readonly<Record<MotionCurve, string>> = {
  smooth: 'Suave',
  subtle: 'Sutil',
  bouncy: 'Con rebote',
};

/** The motion's curves, to try them on the real pages: the one chosen is kept in the browser. */
@Component({
  selector: 'app-curve-picker',
  styleUrl: './curve-picker.scss',
  template: `<fieldset>
    <legend>Curva del movimiento</legend>
    @for (curve of curves; track curve) {
      <label>
        <input
          type="radio"
          name="motion-curve"
          [checked]="motion.curve() === curve"
          (change)="choose(curve)"
        />
        {{ names[curve] }}
      </label>
    }
  </fieldset>`,
})
export class CurvePicker {
  protected readonly motion = inject(Motion);
  protected readonly curves = MOTION_CURVES;
  protected readonly names = CURVE_NAMES;

  constructor() {
    const kept = MOTION_CURVES.find((curve) => curve === localStorage.getItem(STORED_CURVE));
    if (kept !== undefined) this.motion.curve.set(kept);
  }

  protected choose(curve: MotionCurve): void {
    this.motion.curve.set(curve);
    localStorage.setItem(STORED_CURVE, curve);
  }
}

/** Where the cards' arrival chosen is kept between visits. */
const STORED_ARRIVAL = 'qando.dev.arrival';

/**
 * How a page's card may arrive, to choose one (owner, 2026-11-29): only a fade; a fade and a
 * rise; a fade and a rise with its pieces one after another, as the tokens have it.
 */
type Arrival = 'fade' | 'rise' | 'cascade';

const ARRIVALS: readonly Arrival[] = ['fade', 'rise', 'cascade'];

const ARRIVAL_NAMES: Readonly<Record<Arrival, string>> = {
  fade: 'Solo fundido',
  rise: 'Fundido y subida',
  cascade: 'Fundido, subida y cascada',
};

/**
 * What each arrival writes over the tokens on the page, only ever zeros: with reduced motion,
 * whose tokens are zero, nothing moves either way.
 */
const ARRIVAL_WRITES: Readonly<Record<Arrival, Readonly<Record<string, string>>>> = {
  fade: {
    '--q-arrive-rise': '0px',
    '--q-arrive-piece-duration': '0ms',
    '--q-arrive-stagger-duration': '0ms',
  },
  rise: { '--q-arrive-piece-duration': '0ms', '--q-arrive-stagger-duration': '0ms' },
  cascade: {},
};

/** The ways a page's card may arrive, to try them on the real pages: the one chosen is kept. */
@Component({
  selector: 'app-arrival-picker',
  styleUrl: './curve-picker.scss',
  template: `<fieldset>
    <legend>Llegada de las tarjetas</legend>
    @for (arrival of arrivals; track arrival) {
      <label>
        <input
          type="radio"
          name="card-arrival"
          [checked]="chosen() === arrival"
          (change)="choose(arrival)"
        />
        {{ names[arrival] }}
      </label>
    }
  </fieldset>`,
})
export class ArrivalPicker {
  protected readonly arrivals = ARRIVALS;
  protected readonly names = ARRIVAL_NAMES;
  protected readonly chosen = signal<Arrival>('cascade');

  constructor() {
    const kept = ARRIVALS.find((arrival) => arrival === localStorage.getItem(STORED_ARRIVAL));
    if (kept !== undefined) this.write(kept);
  }

  protected choose(arrival: Arrival): void {
    this.write(arrival);
    localStorage.setItem(STORED_ARRIVAL, arrival);
  }

  private write(arrival: Arrival): void {
    this.chosen.set(arrival);
    const root = document.documentElement.style;
    for (const name of Object.keys(ARRIVAL_WRITES.fade)) root.removeProperty(name);
    for (const [name, value] of Object.entries(ARRIVAL_WRITES[arrival])) {
      root.setProperty(name, value);
    }
  }
}

/** The tools' panel, in the page's corner over everything. */
@Component({
  selector: 'app-dev-panel',
  imports: [ArrivalPicker, CurvePicker],
  styleUrl: './dev-panel.scss',
  template: `<app-curve-picker /><app-arrival-picker />`,
})
export class DevPanel {}

/**
 * Tools for development only, over every page once the first has shown: the motion's curve
 * (`CurvePicker`) and how a page's card arrives (`ArrivalPicker`). None for a browser driven by
 * automation (the end-to-end tests), where they would cover the page. The production build
 * replaces this file with one that provides nothing.
 */
export function provideDevTools(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    if (navigator.webdriver) return;
    const app = inject(ApplicationRef);
    const injector = inject(EnvironmentInjector);
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const picker = createComponent(DevPanel, { environmentInjector: injector });
      app.attachView(picker.hostView);
      document.body.append(picker.location.nativeElement as HTMLElement);
      destroyed.onDestroy(() => {
        picker.destroy();
      });
    });
  });
}
