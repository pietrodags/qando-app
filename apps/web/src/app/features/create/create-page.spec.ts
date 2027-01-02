import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { managementTokenSchema } from '@qando/contracts';
import { signedInMark } from '@qando/contracts/auth';
import { type EventCreated } from '@qando/contracts/management';
import { ManagementTokens } from '../../core/auth/management-tokens';
import { Session } from '../../core/auth/session';
import { SignOut } from '../../core/auth/sign-out';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestPage, removeTestPage } from '../../../test/page-height';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { installMotionClock } from '../../../test/motion-clock';
import { TestTransition } from '../../../test/scrolling-page';
import { Motion } from '../../shared/ui/motion';
import { CreatePage } from './create-page';
import pageStyles from './create-page.scss' with { loader: 'text' };
import { WizardDrafts } from './wizard-draft';

@Component({ template: '' })
class Blank {}

describe('CreatePage', () => {
  beforeEach(() => {
    // A tab without a draft, whatever the tests run before left (mutation runs share the storage).
    sessionStorage.clear();
    installTestScreen({ '(min-width: 650px)': true });
    // Monday 15 June 2026.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12));
    TestBed.configureTestingModule({
      imports: [CreatePage],
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Blank }]),
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
    document.cookie = `${signedInMark}=; path=/; max-age=0`;
  });

  async function render(): Promise<ComponentFixture<CreatePage>> {
    const fixture = TestBed.createComponent(CreatePage);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<CreatePage>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function card(fixture: ComponentFixture<CreatePage>): HTMLElement | null {
    return element(fixture).querySelector<HTMLElement>('.card');
  }

  function shown(fixture: ComponentFixture<CreatePage>, id: string): string | undefined {
    return card(fixture)?.querySelector<HTMLInputElement>(`#${id}`)?.value;
  }

  function markedDays(fixture: ComponentFixture<CreatePage>): (string | null)[] {
    return Array.from(card(fixture)?.querySelectorAll('[aria-pressed="true"]') ?? []).map((day) =>
      day.getAttribute('aria-label'),
    );
  }

  async function type(
    fixture: ComponentFixture<CreatePage>,
    id: string,
    value: string,
  ): Promise<void> {
    const input = element(fixture).querySelector<HTMLInputElement>(`#${id}`);
    if (!input) throw new Error(`No field #${id}`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function fillDetails(fixture: ComponentFixture<CreatePage>): Promise<void> {
    await type(fixture, 'event-title', 'Cena de verano');
  }

  async function press(fixture: ComponentFixture<CreatePage>, name: RegExp): Promise<void> {
    const button = Array.from(element(fixture).querySelectorAll('button')).find((candidate) =>
      name.test(candidate.getAttribute('aria-label') ?? candidate.textContent),
    );
    if (!button) throw new Error(`No button ${String(name)}`);
    button.click();
    await fixture.whenStable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(pageStyles)).toEqual([]);
  });

  it('opens on step 1, the title alone', async () => {
    const fixture = await render();

    expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');
    expect(card(fixture)?.querySelector('app-wizard-details')).not.toBeNull();
    expect(shown(fixture, 'event-title')).toBeDefined();
    expect(shown(fixture, 'organizer-name')).toBeUndefined();
  });

  it('starts with nothing typed', async () => {
    const fixture = await render();

    expect(shown(fixture, 'event-title')).toBe('');
    expect(TestBed.inject(WizardDrafts).opening().details).toEqual({
      organizerName: '',
      nameFor: '',
      title: '',
    });
  });

  it('stays on step 1 until the title is valid', async () => {
    const fixture = await render();

    await press(fixture, /^Siguiente$/);

    expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');
  });

  it('goes on to the dates, on the current month, once it is', async () => {
    const fixture = await render();
    await fillDetails(fixture);

    await press(fixture, /^Siguiente$/);

    expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 2');
    expect(card(fixture)?.querySelector('app-wizard-dates h2')?.textContent.trim()).toBe(
      'Junio 2026',
    );
    expect(markedDays(fixture)).toEqual([]);
  });

  it('comes back to step 1 with the arrow of the dates', async () => {
    const fixture = await render();
    await fillDetails(fixture);
    await press(fixture, /^Siguiente$/);

    await press(fixture, /^Volver al paso 1$/);

    expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');
    expect(shown(fixture, 'event-title')).toBe('Cena de verano');
  });

  it('keeps the dates and the month on screen while the organizer visits step 1', async () => {
    const fixture = await render();
    await fillDetails(fixture);
    await press(fixture, /^Siguiente$/);
    await press(fixture, /^Mes siguiente$/);
    await press(fixture, /^lunes, 6 de julio$/);

    await press(fixture, /^Volver al paso 1$/);
    await press(fixture, /^Siguiente$/);

    expect(card(fixture)?.querySelector('h2')?.textContent.trim()).toBe('Julio 2026');
    expect(markedDays(fixture)).toEqual(['lunes, 6 de julio']);
  });

  it('keeps the "Horario" switch as it was left while the organizer visits step 1', async () => {
    const fixture = await render();
    await fillDetails(fixture);
    await press(fixture, /^Siguiente$/);
    await press(fixture, /^sábado, 20 de junio$/);
    const timesSwitch = (): HTMLInputElement | null | undefined =>
      card(fixture)?.querySelector<HTMLInputElement>('input[role="switch"]:not([aria-label])');
    expect(timesSwitch()?.checked).toBe(false);
    timesSwitch()?.click();
    await fixture.whenStable();

    await press(fixture, /^Volver al paso 1$/);
    await press(fixture, /^Siguiente$/);

    expect(timesSwitch()?.checked).toBe(true);
  });

  describe('the smart calendar', () => {
    function asker(fixture: ComponentFixture<CreatePage>): HTMLButtonElement {
      const found = card(fixture)?.querySelector<HTMLButtonElement>(
        'button[aria-label="Generar fechas con IA"]',
      );
      if (!found) throw new Error('No button of the smart calendar');
      return found;
    }

    function field(fixture: ComponentFixture<CreatePage>): HTMLTextAreaElement | null {
      return card(fixture)?.querySelector<HTMLTextAreaElement>('app-phrase-box textarea') ?? null;
    }

    it('keeps what was written in its box while the organizer visits step 1, and is closed when the dates are entered again', async () => {
      const fixture = await render();
      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);
      asker(fixture).click();
      await fixture.whenStable();
      const box = field(fixture);
      if (!box) throw new Error('No text box');
      expect(box.value).toBe('');
      box.value = 'todos los lunes de julio';
      box.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      await press(fixture, /^Volver al paso 1$/);
      await press(fixture, /^Siguiente$/);

      expect(asker(fixture).getAttribute('aria-pressed')).toBe('false');
      expect(field(fixture)).toBeNull();

      asker(fixture).click();
      await fixture.whenStable();

      expect(field(fixture)?.value).toBe('todos los lunes de julio');
    });

    it('keeps what was written in its box and the month on screen after a reload', async () => {
      const left = await render();
      await fillDetails(left);
      await press(left, /^Siguiente$/);
      await press(left, /^Mes siguiente$/);
      asker(left).click();
      await left.whenStable();
      const box = field(left);
      if (!box) throw new Error('No text box');
      box.value = 'todos los lunes de julio';
      box.dispatchEvent(new Event('input'));
      await left.whenStable();

      left.destroy();
      const fixture = await render();
      asker(fixture).click();
      await fixture.whenStable();

      expect(card(fixture)?.querySelector('app-wizard-dates h2')?.textContent.trim()).toBe(
        'Julio 2026',
      );
      expect(field(fixture)?.value).toBe('todos los lunes de julio');
    });
  });

  it('drops a date that is past when the organizer comes back to the dates the day after', async () => {
    const fixture = await render();
    await fillDetails(fixture);
    await press(fixture, /^Siguiente$/);
    await press(fixture, /^lunes, 15 de junio$/);
    expect(markedDays(fixture)).toEqual(['lunes, 15 de junio']);

    await press(fixture, /^Volver al paso 1$/);
    vi.setSystemTime(new Date(2026, 5, 16, 0, 5));
    await press(fixture, /^Siguiente$/);

    expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 2');
    expect(markedDays(fixture)).toEqual([]);
    expect(
      card(fixture)?.querySelector('button[aria-label="Siguiente"]')?.getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('stays on the dates until one is marked, then goes on to the last step, named "último paso", in salmon', async () => {
    const fixture = await render();
    await fillDetails(fixture);
    await press(fixture, /^Siguiente$/);

    await press(fixture, /^Siguiente$/);
    expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 2');

    await press(fixture, /^sábado, 20 de junio$/);
    await press(fixture, /^Siguiente$/);

    expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
    expect(card(fixture)?.querySelector('app-wizard-finish')).not.toBeNull();
  });

  describe('with times asked for', () => {
    afterEach(() => {
      removeTestPage();
    });

    async function askForTimes(): Promise<ComponentFixture<CreatePage>> {
      const fixture = await render();
      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^sábado, 20 de junio$/);
      card(fixture)
        ?.querySelector<HTMLInputElement>('input[role="switch"]:not([aria-label])')
        ?.click();
      await fixture.whenStable();
      return fixture;
    }

    function markedTimes(fixture: ComponentFixture<CreatePage>): string[] {
      return Array.from(
        card(fixture)?.querySelectorAll('app-wizard-times button[aria-pressed="true"]') ?? [],
      ).map((time) => time.textContent.trim());
    }

    it('goes on from the dates to their times, step 3', async () => {
      const fixture = await askForTimes();

      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 3');
      expect(card(fixture)?.querySelector('app-wizard-times [role="group"]')).not.toBeNull();
    });

    async function onLastTimes(): Promise<ComponentFixture<CreatePage>> {
      const fixture = await askForTimes();
      for (const day of ['domingo, 21', 'lunes, 22', 'martes, 23', 'miércoles, 24', 'jueves, 25']) {
        await press(fixture, new RegExp(`^${day} de junio$`));
      }
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Día siguiente$/);
      await press(fixture, /^Día siguiente$/);
      return fixture;
    }

    function place(fixture: ComponentFixture<CreatePage>): string | undefined {
      return card(fixture)?.querySelector('app-step-pager .place')?.textContent.trim();
    }

    function summaryOnScreen(fixture: ComponentFixture<CreatePage>): (string | null)[] {
      return Array.from(
        card(fixture)?.querySelectorAll<HTMLElement>('app-wizard-summary .column') ?? [],
      )
        .filter((column) => !column.inert)
        .map((column) => column.querySelector('ul')?.getAttribute('aria-label') ?? null);
    }

    it('goes on from the times to their summary in the same card, step 3, and from it to the last step, named "último paso"', async () => {
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);

      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 3');
      expect(
        card(fixture)?.querySelector('app-wizard-summary ul[aria-label="sábado, 20 de junio"]'),
      ).not.toBeNull();
      expect(card(fixture)?.querySelector('app-wizard-times')).toBeNull();
      expect(element(fixture).querySelectorAll('.tab')).toHaveLength(2);

      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
      expect(card(fixture)?.querySelector('app-wizard-finish')).not.toBeNull();
    });

    it('carries the row of the "+" button over the times\' arrows with them on a touch screen, as their summary comes', async () => {
      installTestScreen({ '(min-width: 650px)': true, '(hover: none), (pointer: coarse)': true });
      // A part that leaves is held on the page by Angular's leave animations, off in tests by
      // default.
      TestBed.configureTestingModule({ animationsEnabled: true });
      const clock = installMotionClock();
      onTestFinished(() => {
        clock.uninstall();
      });
      await TestBed.inject(Motion).load();
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);

      await press(fixture, /^Siguiente$/);

      // jsdom lays nothing out: the row is where it is, carried by nothing.
      const row = card(fixture)?.querySelector<HTMLElement>('app-wizard-times app-save-offer');
      expect(row?.style.translate).toBe('0px 0px');
      // Faded and taken off the page before the test ends, which takes the stand-in away.
      clock.advance(400);
      await vi.waitFor(() => {
        expect(card(fixture)?.querySelector('app-wizard-times')).toBeNull();
      });
    });

    it('moves the focus to the card when the times give way to their summary, and back', async () => {
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);
      card(fixture)?.querySelector<HTMLElement>('app-step-pager button')?.focus();

      await press(fixture, /^Siguiente$/);

      expect(document.activeElement).toBe(card(fixture));

      card(fixture)?.querySelector<HTMLElement>('app-step-pager button')?.focus();
      await press(fixture, /^Volver a los horarios$/);

      expect(document.activeElement).toBe(card(fixture));
    });

    it('fades the times out where they were, out of reach, as their summary comes, and the summary as the times come back, their arrows and the counter over them carried with the card and their questions changed by cut', async () => {
      TestBed.configureTestingModule({ animationsEnabled: true });
      const clock = installMotionClock();
      onTestFinished(() => {
        clock.uninstall();
      });
      await TestBed.inject(Motion).load();
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);

      await press(fixture, /^Siguiente$/);
      const times = card(fixture)?.querySelector<HTMLElement>('app-wizard-times');
      expect(card(fixture)?.querySelector('app-wizard-summary')).not.toBeNull();
      expect([times?.inert, times?.getAttribute('aria-hidden')]).toEqual([true, 'true']);
      // jsdom lays nothing out: every part as tall as the card, its arrows where they are.
      const arrows = (part: string): string | undefined =>
        card(fixture)?.querySelector<HTMLElement>(`${part} app-step-pager`)?.style.translate;
      expect([arrows('app-wizard-times'), arrows('app-wizard-summary')]).toEqual([
        '0px 0px',
        '0px 0px',
      ]);
      const counter = (part: string): string | undefined =>
        card(fixture)?.querySelector<HTMLElement>(`${part} .over-arrows`)?.style.translate;
      expect([counter('app-wizard-times'), counter('app-wizard-summary')]).toEqual([
        '0px 0px',
        '0px 0px',
      ]);
      const whole = (element: HTMLElement | null | undefined): string[] => [
        element?.style.visibility ?? 'none',
        element?.style.opacity ?? 'none',
      ];
      const question = (part: string): HTMLElement | null | undefined =>
        card(fixture)?.querySelector<HTMLElement>(`${part} .question`);
      expect(question('app-wizard-times')?.style.visibility).toBe('hidden');
      expect(whole(question('app-wizard-summary'))).toEqual(['', '']);
      // Angular takes it off the page a task after it has faded.
      clock.advance(400);
      await vi.waitFor(() => {
        expect(card(fixture)?.querySelector('app-wizard-times')).toBeNull();
      });

      await press(fixture, /^Volver a los horarios$/);
      const summary = card(fixture)?.querySelector<HTMLElement>('app-wizard-summary');
      expect([summary?.inert, summary?.getAttribute('aria-hidden')]).toEqual([true, 'true']);
      expect([arrows('app-wizard-summary'), arrows('app-wizard-times')]).toEqual([
        '0px 0px',
        '0px 0px',
      ]);
      expect(question('app-wizard-summary')?.style.visibility).toBe('hidden');
      expect(whole(question('app-wizard-times'))).toEqual(['', '']);
      clock.advance(400);
      await vi.waitFor(() => {
        expect(card(fixture)?.querySelector('app-wizard-summary')).toBeNull();
      });
    });

    it("keeps the page as tall as was seen of it as the times and their summary take each other's place, and lets it go on another step", async () => {
      const pageHeight = installTestPage(120, 800);
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);
      expect(pageHeight.kept()).toBeNull();

      await press(fixture, /^Siguiente$/);
      expect(pageHeight.kept()).toBe(920);

      pageHeight.scroll(40);
      await press(fixture, /^Volver a los horarios$/);
      expect(pageHeight.kept()).toBe(840);

      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Volver al paso 3$/);

      expect(pageHeight.kept()).toBeNull();
    });

    it('opens the summary on the columns the times showed, and the times on those the summary showed', async () => {
      const fixture = await onLastTimes();

      await press(fixture, /^Siguiente$/);

      expect(place(fixture)).toBe('3 / 3');
      expect(summaryOnScreen(fixture)).toEqual([
        'lunes, 22 de junio',
        'martes, 23 de junio',
        'miércoles, 24 de junio',
        'jueves, 25 de junio',
      ]);

      await press(fixture, /^Día anterior$/);
      await press(fixture, /^Día anterior$/);
      await press(fixture, /^Volver a los horarios$/);

      expect(card(fixture)?.querySelector('app-wizard-times')).not.toBeNull();
      expect(place(fixture)).toBe('1 / 3');
    });

    it('comes back to the summary as it was left with the arrow of the last step', async () => {
      const fixture = await onLastTimes();
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);

      await press(fixture, /^Volver al paso 3$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 3');
      expect(card(fixture)?.querySelector('app-wizard-summary')).not.toBeNull();
      expect(place(fixture)).toBe('3 / 3');
    });

    it('comes back to the summary with the tab of step 3 from the last step', async () => {
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);

      await press(fixture, /^\s*paso 3\s*$/);

      expect(card(fixture)?.querySelector('app-wizard-summary')).not.toBeNull();
    });

    it('opens the times on their first columns when the dates go on to them again', async () => {
      const fixture = await onLastTimes();
      await press(fixture, /^Siguiente$/);

      await press(fixture, /^\s*paso 2\s*$/);
      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.querySelector('app-wizard-times')).not.toBeNull();
      expect(place(fixture)).toBe('1 / 3');
    });

    function endlessMotion(): void {
      const endless = { finished: new Promise<Animation>(() => undefined) } as Animation;
      vi.spyOn(Element.prototype, 'getAnimations').mockReturnValue([endless]);
    }

    function stepThree(fixture: ComponentFixture<CreatePage>): string[] {
      const three = element(fixture).querySelectorAll('section.step')[2];
      const part = three?.querySelector('app-wizard-summary, app-wizard-times')?.localName ?? '';
      const place = three?.querySelector('app-step-pager .place')?.textContent.trim() ?? '';
      return [part, place];
    }

    it('keeps the summary on its columns in step 3 while it folds into its tab', async () => {
      const fixture = await onLastTimes();
      await press(fixture, /^Siguiente$/);
      endlessMotion();

      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
      expect(stepThree(fixture)).toEqual(['app-wizard-summary', '3 / 3']);
    });

    it('keeps the summary on its columns in step 3 while it fades out for an earlier step', async () => {
      const fixture = await onLastTimes();
      await press(fixture, /^Siguiente$/);
      endlessMotion();

      await press(fixture, /^\s*paso 2\s*$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 2');
      expect(stepThree(fixture)).toEqual(['app-wizard-summary', '3 / 3']);
    });

    it('opens again on the summary after a reload', async () => {
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);
      fixture.destroy();

      const again = await render();

      expect(card(again)?.getAttribute('aria-label')).toBe('paso 3');
      expect(card(again)?.querySelector('app-wizard-summary')).not.toBeNull();
    });

    it('keeps what is corrected on a column of the summary: the times have it', async () => {
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Editar sábado, 20 de junio$/);
      await press(fixture, /^\s*18:00\s*$/);
      await press(fixture, /^Cerrar la edición$/);

      await press(fixture, /^Volver a los horarios$/);

      expect(markedTimes(fixture)).toEqual(['18:00']);
    });

    it('comes back to the dates with the arrow of the times, and keeps the times marked', async () => {
      const fixture = await askForTimes();
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^\s*18:00\s*$/);

      await press(fixture, /^Volver al paso 2$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 2');
      expect(markedDays(fixture)).toEqual(['sábado, 20 de junio']);

      await press(fixture, /^Siguiente$/);

      expect(markedTimes(fixture)).toEqual(['18:00']);
    });

    it('has no times step once the switch is turned off', async () => {
      const fixture = await askForTimes();
      card(fixture)
        ?.querySelector<HTMLInputElement>('input[role="switch"]:not([aria-label])')
        ?.click();
      await fixture.whenStable();

      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
      expect(card(fixture)?.querySelector('app-wizard-times')).toBeNull();
      expect(card(fixture)?.querySelector('app-wizard-finish')).not.toBeNull();
    });

    it('has no times step when no date of its own is left to have them', async () => {
      const fixture = await askForTimes();
      // Saturday 20 becomes the first day of a range: held with Shift+Enter, then the last day.
      const saturday = card(fixture)?.querySelector('button[aria-label="sábado, 20 de junio"]');
      saturday?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }),
      );
      await fixture.whenStable();
      await press(fixture, /^lunes, 22 de junio$/);
      expect(markedDays(fixture)).toHaveLength(3);

      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
      expect(card(fixture)?.querySelector('app-wizard-times')).toBeNull();
      expect(card(fixture)?.querySelector('app-wizard-finish')).not.toBeNull();
    });
  });

  it('keeps the title when the organizer goes back to step 1', async () => {
    const fixture = await render();
    await fillDetails(fixture);
    await press(fixture, /^Siguiente$/);

    await press(fixture, /^\s*paso 1\s*$/);

    expect(shown(fixture, 'event-title')).toBe('Cena de verano');
  });

  describe('the last step', () => {
    const ana = { name: 'Ana', email: 'ana@example.com' };
    const nameless = { ...ana, name: '' };
    const created = {
      participationId: 'uHuaiU4BzZfa7oUR2OC3QQ',
      resultsId: 'r3sUlTs4BzZfa7oUR2OC3QQ',
    };

    function settle(): Promise<void> {
      return new Promise((resolve) => setTimeout(resolve));
    }

    async function toLastStep(
      account: typeof ana | null = ana,
    ): Promise<ComponentFixture<CreatePage>> {
      const fixture = await render();
      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^sábado, 20 de junio$/);
      await press(fixture, /^Siguiente$/);
      for (const asked of TestBed.inject(HttpTestingController).match('/api/auth/session')) {
        asked.flush(account);
      }
      await settle();
      await fixture.whenStable();
      if (account?.name === '') await type(fixture, 'organizer-name', 'Ana');
      return fixture;
    }

    function note(fixture: ComponentFixture<CreatePage>): HTMLTextAreaElement {
      const found = card(fixture)?.querySelector<HTMLTextAreaElement>('app-wizard-finish textarea');
      if (!found) throw new Error('No note');
      return found;
    }

    async function writeNote(fixture: ComponentFixture<CreatePage>, text: string): Promise<void> {
      await press(fixture, /Añade un comentario, si quieres\./);
      note(fixture).value = text;
      note(fixture).dispatchEvent(new InputEvent('input'));
      await fixture.whenStable();
    }

    function withEmail(fixture: ComponentFixture<CreatePage>): HTMLInputElement {
      const found = card(fixture)?.querySelector<HTMLInputElement>(
        'app-voter-identity-field label:last-child input',
      );
      if (!found) throw new Error('No way of voting with an email');
      return found;
    }

    function deadline(fixture: ComponentFixture<CreatePage>): string | undefined {
      return Array.from(
        card(fixture)?.querySelectorAll<HTMLSelectElement>('app-deadline-field select') ?? [],
      )
        .map((select) => select.selectedOptions[0]?.textContent.trim())
        .join(' ');
    }

    function phraseBox(fixture: ComponentFixture<CreatePage>): HTMLTextAreaElement | null {
      return card(fixture)?.querySelector<HTMLTextAreaElement>('app-phrase-box textarea') ?? null;
    }

    async function toggleSmartCalendar(fixture: ComponentFixture<CreatePage>): Promise<void> {
      const asker = card(fixture)?.querySelector<HTMLButtonElement>(
        'button[aria-label="Generar fechas con IA"]',
      );
      if (!asker) throw new Error('No button of the smart calendar');
      asker.click();
      await fixture.whenStable();
    }

    interface Sent {
      readonly token: string | null;
      readonly key: string | null;
    }

    function sentWith({ headers }: TestRequest['request']): Sent {
      return { token: headers.get('X-Management-Token'), key: headers.get('Idempotency-Key') };
    }

    async function createEvent(
      fixture: ComponentFixture<CreatePage>,
      answer: EventCreated = created,
    ): Promise<Sent> {
      for (const asked of TestBed.inject(HttpTestingController).match('/api/auth/session')) {
        asked.flush(ana);
      }
      await settle();
      await fixture.whenStable();
      await press(fixture, /^Crear$/);
      const sent = TestBed.inject(HttpTestingController).expectOne({
        method: 'POST',
        url: '/api/events',
      });
      sent.flush(answer, { status: 201, statusText: 'Created' });
      await settle();
      await fixture.whenStable();
      return sentWith(sent.request);
    }

    async function failToCreate(fixture: ComponentFixture<CreatePage>): Promise<Sent> {
      await press(fixture, /^Crear$/);
      const sent = TestBed.inject(HttpTestingController).expectOne({
        method: 'POST',
        url: '/api/events',
      });
      sent.error(new ProgressEvent('error'));
      await settle();
      await fixture.whenStable();
      return sentWith(sent.request);
    }

    it('suggests the day before the first date as the deadline, and shows the email', async () => {
      const fixture = await toLastStep();

      expect(deadline(fixture)).toBe('19 junio 2026');
      expect(card(fixture)?.querySelector('.email')?.textContent.trim()).toBe('ana@example.com');
    });

    it('comes back to the dates with its arrow', async () => {
      const fixture = await toLastStep();

      await press(fixture, /^Volver al paso 2$/);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 2');
    });

    it('keeps the name, the note and how they vote while the organizer visits step 1', async () => {
      const fixture = await toLastStep(nameless);
      await writeNote(fixture, 'Cenamos en casa de Marta.');
      withEmail(fixture).click();
      await fixture.whenStable();

      await press(fixture, /^\s*paso 1\s*$/);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);

      expect(shown(fixture, 'organizer-name')).toBe('Ana');
      expect(note(fixture).value).toBe('Cenamos en casa de Marta.');
      expect(withEmail(fixture).checked).toBe(true);
    });

    it('keeps the other steps closed while the event is sent', async () => {
      const fixture = await toLastStep();

      await press(fixture, /^Crear$/);

      const tabs = Array.from(element(fixture).querySelectorAll<HTMLButtonElement>('button.tab'));
      expect(tabs.map((tab) => tab.disabled)).toEqual([true, true]);
      TestBed.inject(HttpTestingController)
        .expectOne({ method: 'POST', url: '/api/events' })
        .flush(created, { status: 201, statusText: 'Created' });
      await settle();
    });

    async function waitForCode(fixture: ComponentFixture<CreatePage>): Promise<void> {
      const field = card(fixture)?.querySelector<HTMLInputElement>('input[type="email"]');
      if (!field) throw new Error('No email field');
      field.value = 'ana@example.com';
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      await press(fixture, /^Crear$/);
      TestBed.inject(HttpTestingController)
        .expectOne({ method: 'POST', url: '/api/auth/sign-in-code' })
        .flush({ sent: true, resendAfterSeconds: 30 });
      await settle();
      await fixture.whenStable();
    }

    function tabsOff(fixture: ComponentFixture<CreatePage>): boolean[] {
      return Array.from(element(fixture).querySelectorAll<HTMLButtonElement>('button.tab')).map(
        (tab) => tab.disabled,
      );
    }

    it('keeps the other steps closed while the code is waited for, until "Cambiar email"', async () => {
      const fixture = await toLastStep(null);

      await waitForCode(fixture);

      expect(card(fixture)?.querySelector('h2')?.textContent.trim()).toBe('Escribe el código');
      expect(tabsOff(fixture)).toEqual([true, true]);
      await press(fixture, /^\s*Cambiar email\s*$/);
      expect(tabsOff(fixture)).toEqual([false, false]);
    });

    it('opens the other steps again when the event could not be created', async () => {
      const fixture = await toLastStep();
      await press(fixture, /^Crear$/);

      TestBed.inject(HttpTestingController)
        .expectOne({ method: 'POST', url: '/api/events' })
        .error(new ProgressEvent('error'));
      await settle();
      await fixture.whenStable();

      const tabs = Array.from(element(fixture).querySelectorAll<HTMLButtonElement>('button.tab'));
      expect(tabs.map((tab) => tab.disabled)).toEqual([false, false]);
      expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
    });

    async function signOut(): Promise<void> {
      const signedOut = TestBed.inject(Session).signOut();
      TestBed.inject(HttpTestingController)
        .expectOne('/api/auth/sign-out')
        .flush({ signedOut: true });
      await signedOut;
    }

    it('sends the event again with the management token of its first send, also after a visit to step 1', async () => {
      document.cookie = `${signedInMark}=1; path=/`;
      const fixture = await toLastStep();
      const first = await failToCreate(fixture);

      await press(fixture, /^\s*paso 1\s*$/);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);
      const again = await createEvent(fixture);

      expect(managementTokenSchema.safeParse(first.token).success).toBe(true);
      expect(again).toEqual(first);
      expect(TestBed.inject(ManagementTokens).of(created.participationId)).toBe(first.token);
    });

    it('sends the same event with the same key and another token once signed out, the page left meanwhile', async () => {
      const left = await toLastStep();
      const first = await failToCreate(left);
      left.destroy();
      await signOut();
      void TestBed.inject(Session).refresh();

      const again = await createEvent(await render());

      expect(managementTokenSchema.safeParse(again.token).success).toBe(true);
      expect(again.token).not.toBe(first.token);
      expect(first.key).toMatch(/^[\w-]{24,34}$/);
      expect(again.key).toBe(first.key);
    });

    it('opens empty once the event is created after its page was left', async () => {
      const left = await toLastStep();
      await press(left, /^Crear$/);
      const sent = TestBed.inject(HttpTestingController).expectOne({
        method: 'POST',
        url: '/api/events',
      });
      left.destroy();
      sent.flush(created, { status: 201, statusText: 'Created' });
      await settle();

      const fixture = await render();

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');
      expect(shown(fixture, 'event-title')).toBe('');
      expect(TestBed.inject(WizardDrafts).creations()).toBe(1);
    });

    it('sends the same event again when the wizard is open again as its answer arrives, half made no more', async () => {
      const left = await toLastStep();
      await press(left, /^Crear$/);
      const first = TestBed.inject(HttpTestingController).expectOne({
        method: 'POST',
        url: '/api/events',
      });
      left.destroy();
      const open = await render();
      first.flush(created, { status: 201, statusText: 'Created' });
      await settle();
      await press(open, /^\s*paso 1\s*$/);

      expect(TestBed.inject(WizardDrafts).halfMade()).toBeNull();

      await press(open, /^Siguiente$/);
      await press(open, /^Siguiente$/);
      expect(await createEvent(open)).toEqual(sentWith(first.request));
    });

    it('sends an event changed after a lost answer with a management token of its own', async () => {
      const fixture = await toLastStep();
      const first = await failToCreate(fixture);

      await press(fixture, /^\s*paso 1\s*$/);
      await type(fixture, 'event-title', 'Cena de otoño');
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);
      const changed = await createEvent(fixture);

      expect(managementTokenSchema.safeParse(changed.token).success).toBe(true);
      expect(changed.token).not.toBe(first.token);
    });

    it('sends the same event made after "Crear otro evento" with another key and another token', async () => {
      const fixture = await toLastStep();
      const first = await createEvent(fixture);

      await press(fixture, /^\s*Crear otro evento\s*$/);
      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^sábado, 20 de junio$/);
      await press(fixture, /^Siguiente$/);
      const next = await createEvent(fixture);

      expect(managementTokenSchema.safeParse(next.token).success).toBe(true);
      expect(next.token).not.toBe(first.token);
      expect(next.key).toMatch(/^[\w-]{24,34}$/);
      expect(next.key).not.toBe(first.key);
    });

    async function reload(
      fixture: ComponentFixture<CreatePage>,
      account = ana,
    ): Promise<ComponentFixture<CreatePage>> {
      fixture.destroy();
      const again = await render();
      for (const asked of TestBed.inject(HttpTestingController).match('/api/auth/session')) {
        asked.flush(account);
      }
      await settle();
      await again.whenStable();
      return again;
    }

    it('opens again on the step it was left, with everything entered, after a reload', async () => {
      const left = await toLastStep(nameless);
      await writeNote(left, 'Cenamos en casa de Marta.');
      withEmail(left).click();
      await left.whenStable();

      const fixture = await reload(left, nameless);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
      expect(shown(fixture, 'organizer-name')).toBe('Ana');
      expect(note(fixture).value).toBe('Cenamos en casa de Marta.');
      expect(withEmail(fixture).checked).toBe(true);
      await press(fixture, /^Volver al paso 2$/);
      expect(markedDays(fixture)).toEqual(['sábado, 20 de junio']);
      await press(fixture, /^Volver al paso 1$/);
      expect(shown(fixture, 'event-title')).toBe('Cena de verano');
    });

    describe('once somebody signs out', () => {
      let otherTab: BroadcastChannel;

      beforeEach(() => {
        otherTab = new BroadcastChannel('qando.session');
      });

      afterEach(() => {
        otherTab.close();
      });

      async function hear(message: 'signed-out' | 'expired'): Promise<void> {
        const session = TestBed.inject(Session);
        await session.signedIn();
        void session.refresh();
        TestBed.inject(HttpTestingController).expectOne('/api/auth/session').flush(ana);
        await settle();
        expect(session.account()).toEqual(ana);
        otherTab.postMessage(message);
        await vi.waitFor(() => {
          expect(session.account()).toBeNull();
        });
      }

      const ends = [
        { where: 'here', end: signOut },
        { where: 'in another tab', end: () => hear('signed-out') },
      ];

      it.each(ends)('$where, asks for the email anew and keeps the event', async ({ end }) => {
        const fixture = await toLastStep(null);
        await writeNote(fixture, 'Cenamos en casa de Marta.');
        await type(fixture, 'event-email', 'ana@example.com');
        void TestBed.inject(Session).refresh();
        TestBed.inject(HttpTestingController).expectOne('/api/auth/session').flush(ana);
        await settle();

        await end();
        await fixture.whenStable();

        expect(shown(fixture, 'event-email')).toBe('');
        expect(note(fixture).value).toBe('Cenamos en casa de Marta.');
        const kept = TestBed.inject(WizardDrafts).opening();
        expect(kept.details.title).toBe('Cena de verano');
        expect(kept.ending.email).toBe('');
      });

      it.each(ends)('$where, forgets the name typed for the account', async ({ end }) => {
        const fixture = await toLastStep(nameless);
        expect(shown(fixture, 'organizer-name')).toBe('Ana');

        await end();
        await fixture.whenStable();

        expect(TestBed.inject(WizardDrafts).opening().details).toEqual({
          organizerName: '',
          nameFor: '',
          title: 'Cena de verano',
        });
      });

      describe('from the account menu', () => {
        beforeEach(async () => {
          await TestBed.inject(Router).navigateByUrl('/new');
        });

        async function signOutFromMenu(fixture: ComponentFixture<CreatePage>): Promise<string> {
          // The focus is on the menu, which goes with the session.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          const signingOut = TestBed.inject(SignOut).askFromMenu();
          TestBed.inject(HttpTestingController)
            .expectOne('/api/auth/sign-out')
            .flush({ signedOut: true });
          await signingOut;
          await fixture.whenStable();
          return TestBed.inject(Router).url;
        }

        it('stays on the last step, the cursor in the email it asks for', async () => {
          const fixture = await toLastStep();
          await writeNote(fixture, 'Cenamos en casa de Marta.');

          expect(await signOutFromMenu(fixture)).toBe('/new');

          expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
          expect(note(fixture).value).toBe('Cenamos en casa de Marta.');
          expect(document.activeElement).toBe(card(fixture)?.querySelector('#event-email'));
        });

        it('says no more that the event could not be created', async () => {
          const fixture = await toLastStep();
          await failToCreate(fixture);
          expect(card(fixture)?.textContent).toContain('Reintentar');

          await signOutFromMenu(fixture);

          expect(card(fixture)?.textContent).not.toContain('Reintentar');
        });

        it('stays on the dates, the focus on their card', async () => {
          const fixture = await toLastStep();
          await press(fixture, /^Volver al paso 2$/);

          expect(await signOutFromMenu(fixture)).toBe('/new');

          expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 2');
          expect(markedDays(fixture)).toEqual(['sábado, 20 de junio']);
          expect(document.activeElement).toBe(card(fixture));
        });

        async function toTitle(): Promise<HTMLElement | null | undefined> {
          const fixture = await toLastStep();
          await press(fixture, /^Volver al paso 2$/);
          await press(fixture, /^Volver al paso 1$/);
          return card(fixture)?.querySelector<HTMLElement>('#event-title');
        }

        async function toNote(): Promise<HTMLElement> {
          const fixture = await toLastStep();
          await writeNote(fixture, 'Cenamos en casa de Marta.');
          return note(fixture);
        }

        it.each([
          ['the title', toTitle],
          ['the note', toNote],
        ])('leaves the cursor in %s, being written meanwhile', async (_field, open) => {
          const field = await open();
          if (!field) throw new Error('No field');
          const signingOut = TestBed.inject(SignOut).askFromMenu();
          field.focus();

          TestBed.inject(HttpTestingController)
            .expectOne('/api/auth/sign-out')
            .flush({ signedOut: true });
          await signingOut;
          await settle();
          TestBed.tick();

          expect(document.activeElement).toBe(field);
        });

        it('creates no event as the account’s while the session is being ended', async () => {
          const fixture = await toLastStep();
          const signingOut = TestBed.inject(SignOut).askFromMenu();

          await press(fixture, /^Crear$/);
          await settle();

          const http = TestBed.inject(HttpTestingController);
          http.expectNone({ method: 'POST', url: '/api/events' });
          http.expectOne('/api/auth/sign-out').flush({ signedOut: true });
          await signingOut;
          await fixture.whenStable();
          expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
        });

        it('goes to the home page from a wizard with nothing written', async () => {
          const fixture = await render();
          TestBed.inject(HttpTestingController).expectOne('/api/auth/session').flush(ana);
          await settle();

          expect(await signOutFromMenu(fixture)).toBe('/');
        });

        it('goes to the home page once the event is created', async () => {
          const fixture = await toLastStep();
          await createEvent(fixture);

          expect(await signOutFromMenu(fixture)).toBe('/');
        });

        it('goes to the home page while the event is on its way, as it may be stored', async () => {
          const fixture = await toLastStep();
          await press(fixture, /^Crear$/);

          expect(await signOutFromMenu(fixture)).toBe('/');

          TestBed.inject(HttpTestingController)
            .expectOne({ method: 'POST', url: '/api/events' })
            .flush(created, { status: 201, statusText: 'Created' });
          await settle();
        });
      });

      it('in another tab, waits for no code', async () => {
        const fixture = await toLastStep(null);
        await waitForCode(fixture);

        otherTab.postMessage('signed-out');
        await vi.waitFor(() => {
          expect(TestBed.inject(Session).signOuts()).toBe(1);
        });
        await fixture.whenStable();

        expect(shown(fixture, 'event-email')).toBe('');
        expect(tabsOff(fixture)).toEqual([false, false]);
      });

      it('sends the code to the email typed, "Crear" pressed before', async () => {
        const fixture = await toLastStep(null);
        await type(fixture, 'event-email', 'ana@example.com');
        void TestBed.inject(Session).refresh();
        const http = TestBed.inject(HttpTestingController);
        const asked = http.expectOne('/api/auth/session');
        await press(fixture, /^Crear$/);

        otherTab.postMessage('signed-out');
        await vi.waitFor(() => {
          expect(TestBed.inject(Session).signOuts()).toBe(1);
        });
        asked.flush(null);
        await settle();

        expect(
          http.expectOne({ method: 'POST', url: '/api/auth/sign-in-code' }).request.body,
        ).toEqual({ email: 'ana@example.com' });
      });

      it('forgets the name typed as soon as the sign-out is asked, also when it fails', async () => {
        const fixture = await toLastStep(nameless);

        const failed = TestBed.inject(Session).signOut();
        TestBed.inject(HttpTestingController)
          .expectOne('/api/auth/sign-out')
          .flush(null, { status: 500, statusText: 'Server Error' });
        await expect(failed).rejects.toBeDefined();
        await fixture.whenStable();

        expect(shown(fixture, 'organizer-name')).toBe('');
      });

      it('keeps what was typed when the session only expired', async () => {
        const fixture = await toLastStep(null);
        await type(fixture, 'event-email', 'ana@example.com');

        await hear('expired');
        await fixture.whenStable();

        expect(shown(fixture, 'event-email')).toBe('ana@example.com');
      });
    });

    it('comes back to the code waited for after a reload, the other steps closed', async () => {
      const left = await toLastStep(null);
      await waitForCode(left);

      const fixture = await reload(left);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('último paso');
      expect(card(fixture)?.querySelector('.lead strong')?.textContent).toBe('ana@example.com');
      expect(tabsOff(fixture)).toEqual([true, true]);
    });

    it('sends the event again with the same key after a reload', async () => {
      const left = await toLastStep();
      const first = await failToCreate(left);

      const again = await createEvent(await reload(left));

      expect(again.key).toBe(first.key);
    });

    it('sends the event again with the same key the day after, its suggested deadline moved on', async () => {
      const fixture = await toLastStep();
      await press(fixture, /^\s*paso 2\s*$/);
      await press(fixture, /^sábado, 20 de junio$/);
      await press(fixture, /^martes, 30 de junio$/);
      await press(fixture, /^Siguiente$/);
      const first = await failToCreate(fixture);
      const suggested = deadline(fixture);

      vi.setSystemTime(new Date(2026, 5, 16, 9));
      const again = await createEvent(await reload(fixture));

      expect(suggested).toBe('22 junio 2026');
      expect(again).toEqual(first);
    });

    it('sends the event again with the same key another day, a date and the deadline gone past', async () => {
      const fixture = await toLastStep();
      await press(fixture, /^\s*paso 2\s*$/);
      await press(fixture, /^martes, 16 de junio$/);
      await press(fixture, /^Siguiente$/);
      const first = await failToCreate(fixture);
      expect(deadline(fixture)).toBe('15 junio 2026');

      vi.setSystemTime(new Date(2026, 5, 17, 9));
      const again = await createEvent(await reload(fixture));

      expect(again).toEqual(first);
    });

    it('goes to the management page of an event stored by an earlier send whose voting is over', async () => {
      const fixture = await toLastStep();

      await createEvent(fixture, {
        ...created,
        earlier: { deadline: '2026-06-14', votingOpen: false, opensWithToken: true },
      });

      expect(TestBed.inject(Router).url).toBe(`/manage/${created.participationId}`);
      expect((fixture.nativeElement as HTMLElement).querySelector('app-create-done')).toBeNull();
      expect(TestBed.inject(WizardDrafts).halfMade()).toBeNull();
    });

    it('sends the event again with the same key after a reload while the code of an expired session is waited for', async () => {
      const left = await toLastStep();
      const first = await failToCreate(left);
      await press(left, /^Crear$/);
      const http = TestBed.inject(HttpTestingController);
      http
        .expectOne({ method: 'POST', url: '/api/events' })
        .flush(
          { error: { code: 'UNAUTHENTICATED', message: 'x', details: [] } },
          { status: 401, statusText: 'Unauthorized' },
        );
      await settle();
      http.expectOne('/api/auth/session').flush(null);
      await settle();
      http
        .expectOne({ method: 'POST', url: '/api/auth/sign-in-code' })
        .flush({ sent: true, resendAfterSeconds: 30 });
      await settle();
      await left.whenStable();

      const fixture = await reload(left);
      expect(tabsOff(fixture)).toEqual([true, true]);

      const drafts = TestBed.inject(WizardDrafts);
      expect(drafts.toSend(drafts.opening()).idempotencyKey).toBe(first.key);
    });

    it('opens empty again after a reload once the event is created', async () => {
      const left = await toLastStep();
      await createEvent(left);

      const fixture = await reload(left);

      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');
      expect(shown(fixture, 'event-title')).toBe('');
      expect(TestBed.inject(WizardDrafts).opening().details).toEqual({
        organizerName: '',
        nameFor: '',
        title: '',
      });
    });

    it('keeps what is entered after "Crear otro evento" for a reload too', async () => {
      const left = await toLastStep();
      await createEvent(left);
      await press(left, /^\s*Crear otro evento\s*$/);
      await type(left, 'event-title', 'Cena de otoño');

      const fixture = await reload(left);

      expect(shown(fixture, 'event-title')).toBe('Cena de otoño');
      expect(TestBed.inject(WizardDrafts).opening().details).toEqual({
        organizerName: '',
        nameFor: '',
        title: 'Cena de otoño',
      });
    });

    it('leaves only "¡Hecho!" once the event is created, without the steps', async () => {
      const fixture = await toLastStep();

      await createEvent(fixture);

      expect(element(fixture).querySelector('app-step-stack')).toBeNull();
      expect(element(fixture).querySelector('app-create-done h2')?.textContent.trim()).toBe(
        '¡Hecho!',
      );
      expect(element(fixture).querySelector('app-create-done .link')?.textContent.trim()).toBe(
        `${location.host}/vote/uHuaiU4BzZfa7oUR2OC3QQ`,
      );
      expect(element(fixture).querySelector('app-create-done strong')?.textContent.trim()).toBe(
        'viernes, 19 de junio',
      );
    });

    describe('with motion', () => {
      let fades: TestTransition[];

      beforeEach(() => {
        TestBed.configureTestingModule({ animationsEnabled: true });
        fades = [];
        HTMLElement.prototype.animate = () => {
          const fade = new TestTransition('opacity');
          fades.push(fade);
          return fade;
        };
      });

      afterEach(() => {
        Reflect.deleteProperty(HTMLElement.prototype, 'animate');
      });

      it('keeps the steps under "¡Hecho!" until it has come, its heading taking the focus', async () => {
        const fixture = await toLastStep();
        document.body.append(element(fixture));
        element(fixture).querySelector<HTMLElement>('button[type="submit"]')?.focus();

        await createEvent(fixture);

        expect(element(fixture).querySelector<HTMLElement>('app-step-stack')?.inert).toBe(true);
        expect(document.activeElement).toBe(element(fixture).querySelector('app-create-done h2'));

        fades[0]?.finish();
        await settle();

        expect(element(fixture).querySelector('app-step-stack')).toBeNull();
        expect(element(fixture).querySelector('app-create-done')).not.toBeNull();
      });

      it('keeps "¡Hecho!" under the new wizard until it has come', async () => {
        const fixture = await toLastStep();
        await createEvent(fixture);
        fades[0]?.finish();
        await settle();

        await press(fixture, /^\s*Crear otro evento\s*$/);

        expect(element(fixture).querySelector<HTMLElement>('app-create-done')?.inert).toBe(true);
        expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');

        fades[1]?.finish();
        await settle();

        expect(element(fixture).querySelector('app-create-done')).toBeNull();
      });
    });

    it('starts again with nothing on "Crear otro evento", every default back', async () => {
      const fixture = await toLastStep();
      await press(fixture, /^\s*paso 1\s*$/);
      await press(fixture, /^Siguiente$/);
      await press(fixture, /^Siguiente$/);
      await writeNote(fixture, 'Cenamos en casa de Marta.');
      withEmail(fixture).click();
      await fixture.whenStable();
      await createEvent(fixture);

      await press(fixture, /^\s*Crear otro evento\s*$/);

      expect(element(fixture).querySelector('app-create-done')).toBeNull();
      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');
      expect(shown(fixture, 'event-title')).toBe('');
      expect(TestBed.inject(WizardDrafts).opening().details).toEqual({
        organizerName: '',
        nameFor: '',
        title: '',
      });

      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);
      expect(markedDays(fixture)).toEqual([]);
      expect(card(fixture)?.querySelector('app-wizard-dates h2')?.textContent.trim()).toBe(
        'Junio 2026',
      );

      await press(fixture, /^sábado, 27 de junio$/);
      await press(fixture, /^Siguiente$/);

      await press(fixture, /Añade un comentario, si quieres\./);
      expect(note(fixture).value).toBe('');
      expect(withEmail(fixture).checked).toBe(false);
      expect(deadline(fixture)).toBe('22 junio 2026');
    });

    it('shows the dates on the month of today and an empty smart calendar after "Crear otro evento"', async () => {
      const fixture = await render();
      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);
      await toggleSmartCalendar(fixture);
      const box = phraseBox(fixture);
      if (!box) throw new Error('No text box');
      box.value = 'todos los lunes de julio';
      box.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      await toggleSmartCalendar(fixture);
      await press(fixture, /^Mes siguiente$/);
      await press(fixture, /^lunes, 6 de julio$/);
      await press(fixture, /^Siguiente$/);
      await createEvent(fixture);

      await press(fixture, /^\s*Crear otro evento\s*$/);
      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);

      expect(card(fixture)?.querySelector('app-wizard-dates h2')?.textContent.trim()).toBe(
        'Junio 2026',
      );
      await toggleSmartCalendar(fixture);
      expect(phraseBox(fixture)?.value).toBe('');
    });

    it('leaves the steps open after "Crear otro evento"', async () => {
      const fixture = await toLastStep();
      await createEvent(fixture);

      await press(fixture, /^\s*Crear otro evento\s*$/);
      await fillDetails(fixture);
      await press(fixture, /^Siguiente$/);

      const tabs = Array.from(element(fixture).querySelectorAll<HTMLButtonElement>('button.tab'));
      expect(tabs.map((tab) => tab.disabled)).toEqual([false]);
      await press(fixture, /^\s*paso 1\s*$/);
      expect(card(fixture)?.getAttribute('aria-label')).toBe('paso 1');
    });
  });
});
