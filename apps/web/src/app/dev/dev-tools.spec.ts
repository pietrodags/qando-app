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
  });
});
