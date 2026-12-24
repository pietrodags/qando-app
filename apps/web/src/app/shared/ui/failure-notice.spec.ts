import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { RequestFailure } from '../../core/api/request-failure';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { FailureNotice } from './failure-notice';
import { Motion } from './motion';
import noticeStyles from './failure-notice.scss' with { loader: 'text' };

describe('FailureNotice', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [FailureNotice], providers: [provideI18n()] });
  });

  async function render(failure: RequestFailure | null): Promise<ComponentFixture<FailureNotice>> {
    const fixture = TestBed.createComponent(FailureNotice);
    fixture.componentRef.setInput('failure', failure);
    fixture.componentRef.setInput('failedKey', 'vote.confirm.sendError');
    fixture.componentRef.setInput('waitKey', 'vote.confirm.rateLimited');
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<FailureNotice>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function alerted(fixture: ComponentFixture<FailureNotice>): string[] {
    return Array.from(element(fixture).querySelectorAll('[role="alert"]'), (alert) =>
      alert.textContent.trim().replace(/\s+/g, ' '),
    );
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(noticeStyles)).toEqual([]);
  });

  it('says nothing without a failure', async () => {
    const fixture = await render(null);

    expect(element(fixture).textContent.trim()).toBe('');
  });

  it('alerts a failure that trying again may fix', async () => {
    const fixture = await render({ kind: 'failed' });

    expect(alerted(fixture)).toEqual(['No se ha podido enviar tu voto. Inténtalo de nuevo.']);
  });

  function shownCount(fixture: ComponentFixture<FailureNotice>): string | undefined {
    return element(fixture).querySelector('[aria-hidden="true"]')?.textContent.trim();
  }

  it('alerts a rate limit once, with the seconds it starts with, and shows the count', async () => {
    const fixture = await render({ kind: 'limited', seconds: 42 });

    expect(alerted(fixture)).toEqual([
      'Hay demasiadas visitas desde tu red en este momento. Podrás enviar tu voto en 42 s.',
    ]);
    expect(shownCount(fixture)).toBe('Podrás enviar tu voto en 42 s.');
  });

  it('counts down where only the eye reads it: what screen readers hear never changes', async () => {
    const fixture = await render({ kind: 'limited', seconds: 42 });
    fixture.componentRef.setInput('failure', { kind: 'limited', seconds: 41 });
    await fixture.whenStable();

    expect(alerted(fixture)).toEqual([
      'Hay demasiadas visitas desde tu red en este momento. Podrás enviar tu voto en 42 s.',
    ]);
    expect(shownCount(fixture)).toBe('Podrás enviar tu voto en 41 s.');
  });

  it('alerts a new rate limit with its own seconds once the previous one is over', async () => {
    const fixture = await render({ kind: 'limited', seconds: 42 });
    fixture.componentRef.setInput('failure', { kind: 'limited', seconds: 0 });
    await fixture.whenStable();
    fixture.componentRef.setInput('failure', { kind: 'limited', seconds: 30 });
    await fixture.whenStable();

    expect(alerted(fixture)).toEqual([
      'Hay demasiadas visitas desde tu red en este momento. Podrás enviar tu voto en 30 s.',
    ]);
  });

  it('alerts a rate limit that follows a plain failure with its own seconds', async () => {
    const fixture = await render({ kind: 'failed' });
    fixture.componentRef.setInput('failure', { kind: 'limited', seconds: 30 });
    await fixture.whenStable();

    expect(alerted(fixture)).toEqual([
      'Hay demasiadas visitas desde tu red en este momento. Podrás enviar tu voto en 30 s.',
    ]);
  });

  it('goes once the rate limit is over', async () => {
    const fixture = await render({ kind: 'limited', seconds: 0 });

    expect(element(fixture).textContent.trim()).toBe('');
  });

  describe('with motion', () => {
    let clock: MotionClock;

    beforeEach(async () => {
      installTestScreen();
      clock = installMotionClock();
      await TestBed.inject(Motion).load();
    });

    afterEach(() => {
      clock.uninstall();
    });

    function said(fixture: ComponentFixture<FailureNotice>): HTMLElement | null {
      return element(fixture).querySelector('p');
    }

    it('unfolds what it says as a failure comes, and folds it, still said, as the failure goes', async () => {
      const fixture = await render(null);

      fixture.componentRef.setInput('failure', { kind: 'failed' });
      await fixture.whenStable();
      expect(said(fixture)?.style.height).toBe('0px');
      clock.advance(400);
      expect(said(fixture)?.getAttribute('style') ?? '').toBe('');

      fixture.componentRef.setInput('failure', null);
      fixture.componentRef.setInput('failedKey', 'signIn.google.failed');
      await fixture.whenStable();
      clock.advance(200);
      expect(alerted(fixture)).toEqual(['No se ha podido enviar tu voto. Inténtalo de nuevo.']);
      clock.advance(200);
      await vi.waitFor(() => {
        expect(said(fixture)).toBeNull();
      });
    });

    it('shows at once what it says as it is drawn', async () => {
      const fixture = await render({ kind: 'failed' });

      expect(said(fixture)?.getAttribute('style')).toBeNull();
    });
  });

  describe('with its own text for the limit', () => {
    async function renderCodes(seconds: number): Promise<ComponentFixture<FailureNotice>> {
      const fixture = await render(null);
      fixture.componentRef.setInput('limitedKey', 'signIn.tooManyCodes');
      fixture.componentRef.setInput('waitKey', 'signIn.tooManyCodesWait');
      fixture.componentRef.setInput('failure', { kind: 'limited', seconds });
      await fixture.whenStable();
      return fixture;
    }

    it('says that text instead of the one about the network', async () => {
      const fixture = await renderCodes(42);

      expect(alerted(fixture)).toEqual([
        'Has pedido demasiados códigos. Podrás pedir otro en 42 s.',
      ]);
    });

    it('lets the wait be told in minutes, rounded up, from one minute on', async () => {
      const fixture = await renderCodes(2400);
      expect(shownCount(fixture)).toBe('Podrás pedir otro en 40 min.');

      fixture.componentRef.setInput('failure', { kind: 'limited', seconds: 61 });
      await fixture.whenStable();
      expect(shownCount(fixture)).toBe('Podrás pedir otro en 2 min.');

      fixture.componentRef.setInput('failure', { kind: 'limited', seconds: 60 });
      await fixture.whenStable();
      expect(shownCount(fixture)).toBe('Podrás pedir otro en 1 min.');

      fixture.componentRef.setInput('failure', { kind: 'limited', seconds: 59 });
      await fixture.whenStable();
      expect(shownCount(fixture)).toBe('Podrás pedir otro en 59 s.');
      // Heard once, as it started.
      expect(alerted(fixture)).toEqual([
        'Has pedido demasiados códigos. Podrás pedir otro en 40 min.',
      ]);
    });
  });
});
