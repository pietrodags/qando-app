import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import {
  type TestIntersectionObserver,
  installIntersectionObserver,
} from '../../../test/intersection-observer';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { LandingPage } from './landing-page';
import { LandingWaves } from './landing-waves';
import styles from './landing-page.scss' with { loader: 'text' };

@Component({ template: '' })
class Blank {}

describe('LandingPage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let observer: TestResizeObserver;

  beforeEach(() => {
    observer = installResizeObserver();
    Element.prototype.animate = () => ({ finished: new Promise(() => undefined) }) as never;
    TestBed.configureTestingModule({
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'here', component: LandingPage },
          { path: '**', component: Blank },
        ]),
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    observer.uninstall();
    Reflect.deleteProperty(Element.prototype, 'animate');
  });

  async function open({ lessMotion = true } = {}): Promise<void> {
    installTestScreen({ '(prefers-reduced-motion: reduce)': lessMotion });
    harness = await RouterTestingHarness.create('/here?from=a-friend');
    page = harness.routeNativeElement!;
  }

  function said(found: Element | null | undefined): string {
    return (found?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  describe('in place', () => {
    beforeEach(() => open());

    it('has the logo and the ways to the tour and to connecting an assistant in its header', () => {
      const header = page.querySelector('header')!;

      expect(header.querySelector('a img')?.getAttribute('alt')).toBe('qando');
      expect(header.querySelector('a:has(img)')?.getAttribute('href')).toBe('/');
      const links = [...header.querySelectorAll('nav a')];
      expect(links.map(said)).toEqual(['Cómo funciona', 'Conectar una IA']);
      const sections = [...page.querySelectorAll('main section[tabindex="-1"]')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        sections.map(({ id }) => `/here?from=a-friend#${id}`),
      );
    });

    describe('"Cómo funciona"', () => {
      function press(held: MouseEventInit = {}): MouseEvent {
        const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...held });
        page.querySelector('header nav a')!.dispatchEvent(event);
        return event;
      }

      it('starts the tour', () => {
        const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

        const { defaultPrevented } = press();

        expect(scrolled).toHaveBeenCalledOnce();
        expect(document.activeElement?.id).toBe('como-funciona');
        expect(defaultPrevented).toBe(true);
      });

      it.each(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'])(
        'is left to the browser with %s held',
        (key) => {
          const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
          // jsdom cannot follow a link.
          page.addEventListener('click', (event) => {
            left = !event.defaultPrevented;
            event.preventDefault();
          });
          let left = false;

          press({ [key]: true });

          expect(left).toBe(true);
          expect(scrolled).not.toHaveBeenCalled();
        },
      );
    });

    describe('its logo', () => {
      function press(held: MouseEventInit = {}): void {
        const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...held });
        page.querySelector('header a:has(img)')!.dispatchEvent(event);
      }

      it('leads back to its top', () => {
        const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

        press();

        expect(scrolled).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' });
      });

      it('leaves it where it is when pressed to open another tab', () => {
        const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

        press({ ctrlKey: true });

        expect(scrolled).not.toHaveBeenCalled();
      });
    });

    it('keeps the place of the account, the same as in the app', () => {
      expect(page.querySelector('header app-account-corner')).not.toBeNull();
    });

    it('says what qando is', () => {
      expect(said(page.querySelector('main h1'))).toBe('¿Cuándo quedamos?');
      expect(said(page.querySelector('main .lead'))).toBe(
        'qando encuentra la fecha que le va bien a todo el grupo: propones días y horas, compartes un enlace y cada uno vota.',
      );
      expect(page.querySelector('main .lead strong')?.textContent).toBe('qando');
      expect(said(page.querySelector('main .free'))).toBe('Sin contraseñas y sin instalar nada.');
      expect(said(page.querySelector('main .hint'))).toBe('Sigue bajando para ver cómo funciona');
    });

    it('leads to the wizard from the first screen, with an icon, and from the last, in words', () => {
      const leading = [...page.querySelectorAll('a[href="/new"]')];

      expect(leading.map(said)).toEqual(['Crear un evento', 'Crear un evento']);
      expect(leading.map((link) => link.querySelector('svg')?.getAttribute('aria-hidden'))).toEqual(
        ['true', undefined],
      );
      expect(leading[0]?.querySelector('.visually-hidden')).not.toBeNull();
      expect(leading[1]?.querySelector('.visually-hidden')).toBeNull();
    });

    it('tells how it works, connects an assistant, then ends', () => {
      expect([...page.querySelectorAll('main h2:not([inert] *)')].map(said)).toEqual([
        'Un evento en cuatro pasos',
        'O pídeselo a tu IA',
        'Pon fecha a tu próximo plan',
      ]);
    });

    it('has the way to the privacy page in its footer', () => {
      const link = page.querySelector('footer a');

      expect(said(link)).toBe('Privacidad y condiciones');
      expect(link?.getAttribute('href')).toBe('/privacy');
      expect(page.querySelector('footer img')).toBeNull();
    });

    it('says the date and the time at its start and at its end', () => {
      const moments = [...page.querySelectorAll('time')].map(said);

      expect(moments).toHaveLength(2);
      expect(moments[0]).not.toBe('');
      expect(page.querySelector('main time')).not.toBeNull();
      expect(page.querySelector('footer time')).not.toBeNull();
    });

    it('has waves behind it, always moving, with no button to pause them', () => {
      expect(page.querySelector('app-waves-background')).not.toBeNull();
      expect(page.querySelector('app-waves-background button')).toBeNull();
    });

    it('is as green behind as its tour says', () => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
      const waves = harness.routeDebugElement!.query(By.directive(LandingWaves));
      const green = (): number => (waves.componentInstance as LandingWaves).green();
      expect(green()).toBe(0);
      // Laid out, so that the tour is placed: at the page's top, where jsdom puts everything.
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(630);
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(900);

      window.dispatchEvent(new Event('scroll'));
      vi.advanceTimersToNextFrame();
      harness.detectChanges();

      expect(green()).toBe(1);
    });
  });

  describe('its entrance', () => {
    let clock: MotionClock;
    let screen: TestIntersectionObserver;

    beforeEach(async () => {
      clock = installMotionClock();
      screen = installIntersectionObserver();
      await open({ lessMotion: false });
    });

    afterEach(() => {
      clock.uninstall();
      screen.uninstall();
    });

    function hidden(selector: string): boolean[] {
      return [...page.querySelectorAll<HTMLElement>(selector)].map(
        (piece) => piece.closest('[style*="opacity: 0"]') !== null,
      );
    }

    async function see(part: Element): Promise<void> {
      screen.see(part);
      clock.advance(6000);
      await harness.fixture.whenStable();
    }

    it.each([
      ['header:has(nav)', 1],
      ['.hero app-now-pill', 1],
      ['.hero .lead', 2],
      ['.hero a', 1],
      ['.hero .hint', 1],
      ['#tour-title', 1],
      ['app-tour .band', 1],
      ['app-tour app-step-pill', 4],
      ['app-tour app-card-lens', 4],
    ])('brings in the first screen and the tour as the page opens: %s', async (pieces, many) => {
      const all = (state: boolean): boolean[] => Array.from({ length: many }, () => state);
      expect(hidden(pieces)).toEqual(all(true));

      await see(page);

      expect(hidden(pieces)).toEqual(all(false));
    });

    it.each([
      ['its band', '[appEnters]:has(> .band)', [250]],
      ['its heading', '#tour-title', [350]],
      ['its cards', 'app-card-lens', [560, 500, 500, 560]],
      ['their pills', 'app-step-pill', [560, 500, 500, 560]],
    ])("brings in the tour's pieces at their moments: %s", (_, selector, moments) => {
      const pieces = [...page.querySelectorAll<HTMLElement>(`app-tour ${selector}`)];
      const seenAt = new Map<HTMLElement, number>();
      screen.see(page);

      clock.advance(5);
      for (let at = 0; at < 1000; at += 10) {
        for (const piece of pieces) {
          if (piece.style.opacity !== '0' && !seenAt.has(piece)) seenAt.set(piece, at);
        }
        clock.advance(10);
      }

      expect(pieces.map((piece) => seenAt.get(piece))).toEqual(moments);
    });

    it('brings in the title letter by letter', async () => {
      expect(page.querySelectorAll('h1 .letter').length).toBeGreaterThan(1);

      await see(page);

      expect(page.querySelector('h1 .letter')).toBeNull();
      expect(said(page.querySelector('h1'))).toBe('¿Cuándo quedamos?');
    });

    it.each([
      ['app-connect-block', ['h2', '.lead', '.connect', '.band', '.bubble', '.link']],
      ['.closing', ['h2', 'a']],
    ])('brings in each part after them as it is seen: %s', async (part, pieces) => {
      await see(page);
      const selectors = pieces.map((piece) => `${part} ${piece}`);
      for (const selector of selectors) expect(hidden(selector), selector).not.toContain(false);

      await see(page.querySelector(part)!);

      for (const selector of selectors) expect(hidden(selector), selector).not.toContain(true);
    });

    it('types the words of the example chat', async () => {
      expect(page.querySelectorAll('.chat .letter').length).toBeGreaterThan(1);

      await see(page.querySelector('app-connect-block')!);

      expect(page.querySelector('.chat .letter')).toBeNull();
      expect(said(page.querySelector('.chat .asked'))).toMatch(/^Organiza una cena/);
    });
  });
});
