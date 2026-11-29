import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Motion } from '../shared/ui/motion';
import { provideDevTools } from './dev-tools';

@Component({ template: '<p>Página</p>' })
class Page {}

const STORED = 'qando.dev.motionCurve';

describe('provideDevTools', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideDevTools()] });
  });

  afterEach(() => {
    localStorage.clear();
  });

  /** The app's first page, with the tools once it has shown. */
  async function render(): Promise<void> {
    const fixture = TestBed.createComponent(Page);
    await fixture.whenStable();
  }

  function curves(): HTMLInputElement[] {
    return Array.from(document.querySelectorAll<HTMLInputElement>('app-curve-picker input'));
  }

  function chosen(): string | undefined {
    const input = curves().find((curve) => curve.checked);
    return input?.closest('label')?.textContent.trim();
  }

  async function choose(name: string): Promise<void> {
    const input = curves().find((curve) => curve.closest('label')?.textContent.trim() === name);
    if (input === undefined) throw new Error(`No curve ${name}`);
    input.click();
    await TestBed.inject(ApplicationRef).whenStable();
  }

  it('shows the motion curves over the page once it has shown, the smooth one chosen', async () => {
    await render();

    expect(curves().map((curve) => curve.closest('label')?.textContent.trim())).toEqual([
      'Suave',
      'Sutil',
      'Con rebote',
    ]);
    expect(document.querySelector('app-curve-picker legend')?.textContent.trim()).toBe(
      'Curva del movimiento',
    );
    expect(chosen()).toBe('Suave');
  });

  it('sets the curve chosen for the whole app, and keeps it for the next visit', async () => {
    await render();

    await choose('Con rebote');

    expect(TestBed.inject(Motion).curve()).toBe('bouncy');
    expect(localStorage.getItem(STORED)).toBe('bouncy');
    expect(chosen()).toBe('Con rebote');
  });

  it('opens on the curve kept from an earlier visit', async () => {
    localStorage.setItem(STORED, 'subtle');

    await render();

    expect(TestBed.inject(Motion).curve()).toBe('subtle');
    expect(chosen()).toBe('Sutil');
  });

  it('leaves the curve as it is when what was kept is not one', async () => {
    localStorage.setItem(STORED, 'elastic');

    await render();

    expect(TestBed.inject(Motion).curve()).toBe('smooth');
  });

  it('shows nothing to a browser driven by automation, as in the end-to-end tests', async () => {
    Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => true });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, 'webdriver');
    });

    await render();

    expect(document.querySelector('app-curve-picker')).toBeNull();
  });

  it('takes the tools away with the app', async () => {
    await render();

    TestBed.resetTestingModule();

    expect(document.querySelector('app-curve-picker')).toBeNull();
    expect(document.querySelector('app-arrival-picker')).toBeNull();
  });

  describe("the cards' arrival", () => {
    const STORED_ARRIVAL = 'qando.dev.arrival';
    /** What each arrival writes over the motion's tokens on the page. */
    const WRITTEN = ['--q-arrive-rise', '--q-arrive-piece-duration', '--q-arrive-stagger-duration'];

    afterEach(() => {
      for (const name of WRITTEN) document.documentElement.style.removeProperty(name);
    });

    function arrivals(): HTMLInputElement[] {
      return Array.from(document.querySelectorAll<HTMLInputElement>('app-arrival-picker input'));
    }

    function arrivalChosen(): string | undefined {
      return arrivals()
        .find((arrival) => arrival.checked)
        ?.closest('label')
        ?.textContent.trim();
    }

    async function chooseArrival(name: string): Promise<void> {
      const input = arrivals().find(
        (arrival) => arrival.closest('label')?.textContent.trim() === name,
      );
      if (input === undefined) throw new Error(`No arrival ${name}`);
      input.click();
      await TestBed.inject(ApplicationRef).whenStable();
    }

    /** What the page's tokens are written over with, by name. */
    function written(): Record<string, string> {
      return Object.fromEntries(
        WRITTEN.map((name) => [name, document.documentElement.style.getPropertyValue(name)]),
      );
    }

    it('shows the three arrivals beside the curves, the one with its pieces in turn chosen', async () => {
      await render();

      expect(arrivals().map((arrival) => arrival.closest('label')?.textContent.trim())).toEqual([
        'Solo fundido',
        'Fundido y subida',
        'Fundido, subida y cascada',
      ]);
      expect(document.querySelector('app-arrival-picker legend')?.textContent.trim()).toBe(
        'Llegada de las tarjetas',
      );
      expect(arrivalChosen()).toBe('Fundido, subida y cascada');
      expect(written()).toEqual({
        '--q-arrive-rise': '',
        '--q-arrive-piece-duration': '',
        '--q-arrive-stagger-duration': '',
      });
    });

    it('takes the rise and the pieces in turn away for a fade only, and keeps it', async () => {
      await render();

      await chooseArrival('Solo fundido');

      expect(written()).toEqual({
        '--q-arrive-rise': '0px',
        '--q-arrive-piece-duration': '0ms',
        '--q-arrive-stagger-duration': '0ms',
      });
      expect(localStorage.getItem(STORED_ARRIVAL)).toBe('fade');
      expect(arrivalChosen()).toBe('Solo fundido');
    });

    it('takes only the pieces in turn away for a fade and a rise', async () => {
      await render();

      await chooseArrival('Fundido y subida');

      expect(written()).toEqual({
        '--q-arrive-rise': '',
        '--q-arrive-piece-duration': '0ms',
        '--q-arrive-stagger-duration': '0ms',
      });
      expect(localStorage.getItem(STORED_ARRIVAL)).toBe('rise');
    });

    it('gives the tokens back for the pieces in turn', async () => {
      await render();
      await chooseArrival('Solo fundido');

      await chooseArrival('Fundido, subida y cascada');

      expect(written()).toEqual({
        '--q-arrive-rise': '',
        '--q-arrive-piece-duration': '',
        '--q-arrive-stagger-duration': '',
      });
      expect(localStorage.getItem(STORED_ARRIVAL)).toBe('cascade');
    });

    it('opens on the arrival kept from an earlier visit', async () => {
      localStorage.setItem(STORED_ARRIVAL, 'rise');

      await render();

      expect(arrivalChosen()).toBe('Fundido y subida');
      expect(written()['--q-arrive-piece-duration']).toBe('0ms');
    });

    it('leaves the arrival as it is when what was kept is not one', async () => {
      localStorage.setItem(STORED_ARRIVAL, 'bounce');

      await render();

      expect(arrivalChosen()).toBe('Fundido, subida y cascada');
      expect(written()['--q-arrive-piece-duration']).toBe('');
    });
  });
});
