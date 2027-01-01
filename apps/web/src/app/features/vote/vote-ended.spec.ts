import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Option } from '@qando/contracts/public-events';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { BackLink } from '../../shared/ui/back-link';
import { type Ended, type LateNotice, VoteEnded } from './vote-ended';
import endedStyles from './vote-ended.scss' with { loader: 'text' };

const id = '6f1c2a0e-0000-4000-8000-000000000001';

describe('VoteEnded', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [VoteEnded], providers: [provideI18n()] });
  });

  async function render(ended: Ended): Promise<ComponentFixture<VoteEnded>> {
    const fixture = TestBed.createComponent(VoteEnded);
    fixture.componentRef.setInput('ended', ended);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<VoteEnded>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function textOf(fixture: ComponentFixture<VoteEnded>, selector: string): string | undefined {
    return element(fixture).querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(endedStyles)).toEqual([]);
  });

  describe('with an arrow back, which the page it stands on gives it', () => {
    @Component({
      imports: [VoteEnded, BackLink],
      template: `
        <app-vote-ended [ended]="ended">
          <app-back-link [to]="{ url: '/my-events', state: {} }" label="Volver a Mis eventos" />
          <p class="added">Avisa al grupo</p>
        </app-vote-ended>
      `,
    })
    class WithArrow {
      readonly ended: Ended = { kind: 'cancelled', title: 'Cena de verano' };
    }

    it('puts it beside the title, which keeps room for it, and the rest under the card', async () => {
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      const fixture = TestBed.createComponent(WithArrow);
      await fixture.whenStable();
      const card = (fixture.nativeElement as HTMLElement).querySelector('app-vote-ended')!;

      expect(card.querySelector('.top.with-back > app-back-link + h1.title')).not.toBeNull();
      expect(card.querySelector('.top a')?.getAttribute('href')).toBe('/my-events');
      expect(card.lastElementChild?.textContent).toBe('Avisa al grupo');
    });

    it('keeps no room beside the title without one', async () => {
      const fixture = await render({ kind: 'cancelled', title: 'Cena de verano' });

      expect(element(fixture).querySelector('.top:not(.with-back) > h1.title')).not.toBeNull();
    });
  });

  it("writes the confirmed date's time zone in the quiet text that reads on the green card", () => {
    const zone = /\.zone\s*\{[^}]*?color:\s*([^;]+);/.exec(endedStyles)?.[1];

    expect(zone).toBe('var(--q-on-success-subtle)');
  });

  describe('when voting is closed', () => {
    const closed = { kind: 'closed', title: 'Cena de verano', organizerName: 'ana' } as const;

    it('says so under the title, and that the organizer will tell the date', async () => {
      const fixture = await render({ ...closed, notice: null });

      expect(textOf(fixture, 'h1')).toBe('Cena de verano');
      expect(textOf(fixture, 'h2')).toBe('Votación cerrada');
      expect(textOf(fixture, '.message')).toBe(
        'Ya no se puede votar. Ana comunicará la fecha del evento.',
      );
      expect(element(fixture).classList).toContain('closed');
      expect(element(fixture).querySelector('.notice')).toBeNull();
    });

    it.each([
      ['voted', 'Tu voto quedó registrado.'],
      ['lateVote', 'Tu voto no ha llegado a tiempo: la votación se cerró antes de enviarlo.'],
      ['lateEdit', 'Tus cambios no han llegado a tiempo: se mantiene el voto que enviaste antes.'],
    ] as const)('adds the notice of the vote (%s), its lead-in in bold', async (notice, text) => {
      const fixture = await render({ ...closed, notice });

      expect(textOf(fixture, '.notice')).toBe(text);
      expect(element(fixture).querySelector('.notice strong')).not.toBeNull();
    });
  });

  it('reads out a notice that arrives after the closed card', async () => {
    const closed = { kind: 'closed', title: 'Cena de verano', organizerName: 'ana' } as const;
    const fixture = await render({ ...closed, notice: null });
    const status = element(fixture).querySelector('[role="status"]');
    expect(status?.textContent.trim()).toBe('');

    fixture.componentRef.setInput('ended', { ...closed, notice: 'lateVote' });
    await fixture.whenStable();

    expect(element(fixture).querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toContain('Tu voto no ha llegado a tiempo');
  });

  describe('when the organizer confirmed a date', () => {
    async function confirmed(
      option: Omit<Option, 'id'>,
      notice: LateNotice | null = null,
    ): Promise<ComponentFixture<VoteEnded>> {
      return render(confirmedEnded(option, notice));
    }

    function confirmedEnded(option: Omit<Option, 'id'>, notice: LateNotice | null): Ended {
      return {
        kind: 'confirmed',
        title: 'Cena de verano',
        organizerName: 'ana',
        option: { id, ...option },
        timeZone,
        notice,
      };
    }

    const july10 = { dates: { kind: 'single', date: '2026-07-10' }, time: null } as const;

    let timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const otherZone = timeZone === 'America/New_York' ? 'Asia/Tokyo' : 'America/New_York';

    afterEach(() => {
      timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    });

    it('shows the date with its weekday and year, and who chose it', async () => {
      const fixture = await confirmed({
        dates: { kind: 'single', date: '2026-07-10' },
        time: null,
      });

      expect(textOf(fixture, 'h2')).toBe('Fecha confirmada');
      expect(textOf(fixture, '.date')).toBe('viernes 10 de julio de 2026');
      expect(textOf(fixture, '.message')).toBe('Ana ha elegido esta fecha. Ya no se puede votar.');
      expect(element(fixture).classList).toContain('confirmed');
      expect(element(fixture).querySelector('.notice')).toBeNull();
    });

    it.each([
      ['lateVote', 'Tu voto no ha llegado a tiempo: la votación se cerró antes de enviarlo.'],
      ['lateEdit', 'Tus cambios no han llegado a tiempo: se mantiene el voto que enviaste antes.'],
    ] as const)('adds the notice of a vote sent too late (%s), in bold', async (notice, text) => {
      const fixture = await confirmed(july10, notice);

      expect(textOf(fixture, '.notice')).toBe(text);
      expect(element(fixture).querySelector('.notice strong')).not.toBeNull();
    });

    it('reads out a notice that arrives after the confirmed card', async () => {
      const fixture = await confirmed(july10);
      const status = element(fixture).querySelector('[role="status"]');
      expect(status?.textContent.trim()).toBe('');

      fixture.componentRef.setInput('ended', confirmedEnded(july10, 'lateVote'));
      await fixture.whenStable();

      expect(element(fixture).querySelector('[role="status"]')).toBe(status);
      expect(status?.textContent).toContain('Tu voto no ha llegado a tiempo');
    });

    it('adds the time, without its leading zero', async () => {
      const fixture = await confirmed({
        dates: { kind: 'single', date: '2026-07-10' },
        time: { kind: 'single', at: '09:30' },
      });

      expect(textOf(fixture, '.date')).toBe('viernes 10 de julio de 2026, 9:30');
    });

    it('adds a range of times', async () => {
      const fixture = await confirmed({
        dates: { kind: 'single', date: '2026-07-10' },
        time: { kind: 'range', start: '20:00', end: '22:00' },
      });

      expect(textOf(fixture, '.date')).toBe('viernes 10 de julio de 2026, 20:00 a 22:00');
    });

    it("names the event's time zone under a time when the browser is in another", async () => {
      timeZone = otherZone;
      const fixture = await confirmed({
        dates: { kind: 'single', date: '2026-07-10' },
        time: { kind: 'single', at: '20:00' },
      });

      expect(textOf(fixture, '.zone')).toBe(
        `Hora de ${otherZone === 'Asia/Tokyo' ? 'Tokyo' : 'New York'}`,
      );
    });

    it("says nothing of the zone in the browser's own, or for a whole day", async () => {
      const ownZone = await confirmed({
        dates: { kind: 'single', date: '2026-07-10' },
        time: { kind: 'single', at: '20:00' },
      });
      expect(element(ownZone).querySelector('.zone')).toBeNull();

      timeZone = otherZone;
      const wholeDay = await confirmed({
        dates: { kind: 'single', date: '2026-07-10' },
        time: null,
      });
      expect(element(wholeDay).querySelector('.zone')).toBeNull();
    });

    it('shows both ends of a range of days', async () => {
      const fixture = await confirmed({
        dates: { kind: 'range', start: '2026-07-10', end: '2026-07-12' },
        time: null,
      });

      expect(textOf(fixture, '.date')).toBe(
        'viernes 10 de julio de 2026 a domingo 12 de julio de 2026',
      );
    });
  });

  it('says a cancelled event was cancelled, under the title it kept', async () => {
    const fixture = await render({ kind: 'cancelled', title: 'Cena de verano' });

    expect(textOf(fixture, 'h1')).toBe('Cena de verano');
    expect(textOf(fixture, 'h2')).toBe('Evento cancelado');
    expect(textOf(fixture, '.message')).toBe(
      'Este evento ha sido cancelado. Ya no se puede votar.',
    );
    expect(element(fixture).classList).toContain('cancelled');
  });

  it('takes the focus to its heading, so a screen reader follows the change', async () => {
    const fixture = await render({ kind: 'cancelled', title: 'Cena de verano' });
    TestBed.tick();

    const heading = element(fixture).querySelector('h2');
    expect(heading?.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(heading);
  });

  it('does not scroll the page as its heading takes the focus', async () => {
    const focused = vi.spyOn(HTMLElement.prototype, 'focus');

    await render({ kind: 'cancelled', title: 'Cena de verano' });

    expect(focused.mock.calls).toEqual([[{ preventScroll: true }]]);
    focused.mockRestore();
  });

  it('leaves the focus where the person put it meanwhile, as on the account menu’s button', async () => {
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();

    try {
      await render({ kind: 'cancelled', title: 'Cena de verano' });
      TestBed.tick();

      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });
});
