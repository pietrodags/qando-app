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

/**
 * Tools for development only, over every page once the first has shown: the motion's curve
 * (`CurvePicker`). None for a browser driven by automation (the end-to-end tests), where they
 * would cover the page. The production build replaces this file with one that provides nothing.
 */
export function provideDevTools(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    if (navigator.webdriver) return;
    const app = inject(ApplicationRef);
    const injector = inject(EnvironmentInjector);
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const picker = createComponent(CurvePicker, { environmentInjector: injector });
      app.attachView(picker.hostView);
      document.body.append(picker.location.nativeElement as HTMLElement);
      destroyed.onDestroy(() => {
        picker.destroy();
      });
    });
  });
}
