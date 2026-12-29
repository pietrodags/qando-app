import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ManagedEvent, Option } from '@qando/contracts';
import { SignOut } from '../../core/auth/sign-out';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { installTestPage, removeTestPage } from '../../../test/page-height';
import { OrganizerVote } from './organizer-vote';
import voteStyles from './organizer-vote.scss' with { loader: 'text' };

const EVENT = 'k3Jd9aB2cD4eF6gH8iJ0kL';
const VOTE = `/api/events/${EVENT}/vote`;
const MANAGED = `/api/events/${EVENT}`;
const MINE = `/api/public/events/${EVENT}/participations/mine`;
const HELD_KEY = `qando.voteToken.${EVENT}`;
const HELD = 'heldheldheldheldheldhe';

function option(n: number, date: string, at?: string): Option {
  return {
    id: `6f1c2a0e-0000-4000-8000-00000000000${String(n)}`,
    dates: { kind: 'single', date },
    time: at === undefined ? null : { kind: 'single', at },
  };
}

const july10 = option(1, '2026-07-10');
const july11 = option(2, '2026-07-11');

const cena: ManagedEvent = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [july10, july11],
  confirmedOption: null,
  voterIdentity: 'named',
  voters: 0,
  organizerVote: null,
  recommendedOptionIds: [],
  participationId: EVENT,
  resultsId: 'Qw7p2aB2cD4eF6gH8iJ0kL',
  emails: [],
};

function errorBody(code: string) {
  return { error: { code, message: code, details: [] } };
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('OrganizerVote', () => {
  let httpTesting: HttpTestingController;
  let fixture: ComponentFixture<OrganizerVote>;
  let left: number;

  beforeEach(() => {
    localStorage.clear();
    installTestScreen();
    installTestPage(0);
    left = 0;
    TestBed.configureTestingModule({
      imports: [OrganizerVote],
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    removeTestPage();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  function signedIn(name: string | null): void {
    const account = name === null ? null : { name, email: 'pietro@example.com' };
    httpTesting.match('/api/auth/session').forEach((asked) => {
      asked.flush(account);
    });
  }

  async function shown(event: ManagedEvent = cena, name: string | null = 'Pietro'): Promise<void> {
    fixture = TestBed.createComponent(OrganizerVote);
    fixture.componentRef.setInput('event', event);
    fixture.componentInstance.leave.subscribe(() => (left += 1));
    fixture.detectChanges();
    signedIn(name);
    await stable();
  }

  async function stable(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
  }

  function page(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(): string {
    return page().textContent.replace(/\s+/g, ' ');
  }

  function button(name: string): HTMLButtonElement {
    const found = [...page().querySelectorAll('button')].find(
      (one) => (one.getAttribute('aria-label') ?? one.textContent).trim() === name,
    );
    if (!found) throw new Error(`No button "${name}" in: ${text()}`);
    return found;
  }

  async function press(name: string): Promise<void> {
    const pressed = button(name);
    pressed.focus();
    pressed.click();
    await stable();
  }

  function answers(): (string | null)[] {
    return [...page().querySelectorAll('button.day')].map((day) => day.getAttribute('aria-label'));
  }

  async function sent(name = 'Confirmar mis días'): Promise<TestRequest> {
    await press(name);
    button('Confirmar mi voto').click();
    fixture.detectChanges();
    return httpTesting.expectOne(VOTE);
  }

  async function heldVote(vote: object | null, status = 200): Promise<void> {
    const read = httpTesting.expectOne(MINE);
    expect(read.request.headers.get('x-vote-token')).toBe(HELD);
    read.flush(vote, { status, statusText: 'Answered' });
    await stable();
  }

  async function ownerAsked(owner: boolean): Promise<void> {
    const asked = httpTesting.expectOne(MANAGED);
    expect(asked.request.headers.has('x-management-token')).toBe(false);
    if (owner) asked.flush(cena);
    else asked.flush(errorBody('FORBIDDEN'), { status: 403, statusText: 'Forbidden' });
    await stable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(voteStyles)).toEqual([]);
  });

  it('opens the days at once, with every option available', async () => {
    await shown();

    expect(page().querySelector('h1')?.textContent).toBe('Cena de verano');
    expect(text()).not.toContain('Votación anónima');
    expect(answers()).toEqual([
      'viernes, 10 de julio: Disponible',
      'sábado, 11 de julio: Disponible',
    ]);
    expect(text()).not.toContain('Las opciones han cambiado');
    expect(page().querySelector('app-vote-confirm')).toBeNull();
    expect(button('Confirmar mis días')).toBeDefined();
  });

  it('says in an anonymous event that the vote carries no name', async () => {
    await shown({ ...cena, voterIdentity: 'anonymous' });

    expect(text()).toContain('Votación anónima: tu voto no llevará tu nombre.');
  });

  it('starts from the vote the organizer already sent', async () => {
    await shown({ ...cena, voters: 1, organizerVote: { [july10.id]: 'preferred' } });

    expect(answers()).toEqual([
      'viernes, 10 de julio: Preferido',
      'sábado, 11 de julio: Disponible',
    ]);
  });

  it('goes back to the event’s management', async () => {
    await shown();

    await press('Volver a la gestión');

    expect(left).toBe(1);
  });

  it('sends the vote and offers to share the link and to manage the event', async () => {
    await shown();
    page().querySelector<HTMLElement>('button.day')?.click();
    fixture.detectChanges();

    const request = await sent();
    expect(request.request.body).toEqual({
      votes: { [july10.id]: 'unavailable', [july11.id]: 'available' },
    });
    expect(request.request.headers.has('x-vote-token')).toBe(false);
    request.flush({ ...cena, voters: 1 });
    await stable();

    expect(text()).toContain('Tu respuesta ha sido registrada correctamente.');
    expect(text()).toContain('Comparte el enlace para que voten los demás.');
    expect(page().querySelector('app-share-links')).not.toBeNull();
    await press('Gestionar evento');
    expect(left).toBe(1);
  });

  it('says what confirming does, until when the vote can be changed', async () => {
    await shown();
    await press('Confirmar mis días');

    expect(text()).toContain(
      'Si confirmas, tu voto contará con los de los demás. Podrás cambiarlo hasta el 1 de julio de 2026.',
    );
    expect(page().querySelector<HTMLElement>('app-vote-days')?.inert).toBe(true);

    await press('Volver atrás');
    expect(page().querySelector('app-vote-confirm')).toBeNull();
  });

  it('says that a vote already sent was updated', async () => {
    await shown({ ...cena, voters: 1, organizerVote: { [july10.id]: 'preferred' } });

    (await sent()).flush({ ...cena, voters: 1 });
    await stable();

    expect(text()).toContain('Tu voto ha sido actualizado correctamente.');
  });

  it('goes through the times, and back to the dates', async () => {
    await shown({
      ...cena,
      options: [option(1, '2026-07-10', '20:00'), option(2, '2026-07-10', '21:00')],
    });

    await press('Elegir las horas');
    await press('Volver a las fechas');
    await press('Elegir las horas');
    const request = await sent('Confirmar mis horas');

    expect(request.request.body).toEqual({
      votes: { [july10.id]: 'available', [july11.id]: 'available' },
    });
    request.flush(cena);
    await stable();
  });

  it('holds the steps while the vote is on its way, and lets it be sent again when lost', async () => {
    await shown();
    const lost = await sent();
    expect(button('Confirmar mi voto').disabled).toBe(true);

    lost.error(new ProgressEvent('error'));
    await stable();
    expect(text()).toContain('No se ha podido enviar tu voto. Inténtalo de nuevo.');

    button('Confirmar mi voto').click();
    fixture.detectChanges();
    httpTesting.expectOne(VOTE).flush({ ...cena, voters: 1 });
    await stable();
    expect(text()).toContain('Tu respuesta ha sido registrada correctamente.');
  });

  it('holds the vote while a sign-out is on its way', async () => {
    await shown();
    await press('Confirmar mis días');

    void TestBed.inject(SignOut).ask();
    fixture.detectChanges();
    expect(button('Confirmar mi voto').disabled).toBe(true);

    httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
    await stable();
    signedIn(null);
  });

  it('shows the new options when they were replaced meanwhile', async () => {
    const july12 = option(3, '2026-07-12');
    await shown({ ...cena, voters: 1, organizerVote: { [july10.id]: 'unavailable' } });
    const conflict = { status: 409, statusText: 'Conflict' };
    (await sent()).flush(errorBody('OPTIONS_CHANGED'), conflict);
    await settle();
    httpTesting.expectOne(MANAGED).flush({ ...cena, options: [july12] });
    await stable();

    expect(text()).toContain('Las opciones han cambiado: vuelve a marcar tus preferencias.');
    expect(answers()).toEqual(['domingo, 12 de julio: Disponible']);
    expect(page().querySelector('app-vote-confirm')).toBeNull();

    (await sent()).flush({ ...cena, voters: 1 });
    await stable();
    expect(text()).toContain('Tu respuesta ha sido registrada correctamente.');
  });

  it('goes back from the times to the new days when the options were replaced meanwhile', async () => {
    // Only one day has a time.
    await shown({ ...cena, options: [option(1, '2026-07-10', '20:00'), july11] });
    await press('Elegir las horas');
    const conflict = { status: 409, statusText: 'Conflict' };
    (await sent('Confirmar mis horas')).flush(errorBody('OPTIONS_CHANGED'), conflict);
    await settle();
    httpTesting.expectOne(MANAGED).flush(cena);
    await stable();

    expect(answers()).toEqual([
      'viernes, 10 de julio: Disponible',
      'sábado, 11 de julio: Disponible',
    ]);
    expect(button('Confirmar mis días').disabled).toBe(false);
  });

  it('goes back to the management when the event no longer takes votes', async () => {
    await shown();

    (await sent()).flush(errorBody('VOTING_CLOSED'), { status: 409, statusText: 'Conflict' });
    await stable();

    expect(left).toBe(1);
  });

  describe('with a vote this browser holds', () => {
    const held = { name: ' pietro ', votes: { [july10.id]: 'unavailable' } };
    const own = { [july10.id]: 'unavailable', [july11.id]: 'available' } as const;
    const theirs = { name: 'Pietro', votes: own, byOrganizer: true };

    beforeEach(() => {
      localStorage.setItem(HELD_KEY, HELD);
    });

    it('starts from the one with the organizer’s name, which becomes theirs', async () => {
      await shown();
      await heldVote(held);
      await ownerAsked(true);
      expect(answers()[0]).toBe('viernes, 10 de julio: No puedo');

      const request = await sent();
      expect(request.request.headers.get('x-vote-token')).toBe(HELD);
      expect(localStorage.getItem(HELD_KEY)).toBe(HELD);
      request.flush({ ...cena, voters: 1 });
      await stable();
      await heldVote(theirs);

      expect(text()).toContain('Tu voto ha sido actualizado correctamente.');
      expect(localStorage.getItem(HELD_KEY)).toBeNull();
    });

    it.each([
      ['of another name', { ...held, name: 'Laura' }],
      ['with no name', { ...held, name: undefined }],
    ])('leaves alone one %s', async (_which, vote) => {
      await shown();
      await heldVote(vote);
      await ownerAsked(true);
      expect(answers()[0]).toBe('viernes, 10 de julio: Disponible');

      const request = await sent();
      expect(request.request.headers.has('x-vote-token')).toBe(false);
      request.flush({ ...cena, voters: 2 });
      await stable();
      await heldVote(vote);
      expect(localStorage.getItem(HELD_KEY)).toBe(HELD);
    });

    it('keeps the one sent that counts beside, the organizer having voted elsewhere meanwhile', async () => {
      await shown();
      await heldVote(held);
      await ownerAsked(true);

      (await sent()).flush({ ...cena, voters: 2 });
      await stable();
      await heldVote(held);

      expect(text()).toContain('¡Hecho!');
      expect(localStorage.getItem(HELD_KEY)).toBe(HELD);
    });

    it('thanks for the vote stored though the one held cannot be read then', async () => {
      await shown();
      await heldVote(held);
      await ownerAsked(true);

      (await sent()).flush({ ...cena, voters: 1 });
      await stable();
      await heldVote(null, 500);

      expect(text()).toContain('¡Hecho!');
    });

    it('leaves alone the one of a helper, whose session is not the owner’s', async () => {
      await shown();
      await heldVote(held);
      await ownerAsked(false);

      expect(answers()[0]).toBe('viernes, 10 de julio: Disponible');
      expect(localStorage.getItem(HELD_KEY)).toBe(HELD);
    });

    it('leaves alone a token that holds no vote', async () => {
      await shown();
      await heldVote(null, 403);

      expect(answers()[0]).toBe('viernes, 10 de julio: Disponible');
    });

    it('does not look for it in an anonymous event, where it may be anybody’s', async () => {
      await shown({ ...cena, voterIdentity: 'anonymous' });

      expect(answers()[0]).toBe('viernes, 10 de julio: Disponible');
    });

    it.each(['named', 'verified'] as const)(
      'lets go of the organizer’s own as it opens, for nobody to find it signed out: %s',
      async (voterIdentity) => {
        await shown({ ...cena, voterIdentity, voters: 1, organizerVote: own });
        await heldVote(theirs);

        expect(answers()[0]).toBe('viernes, 10 de julio: No puedo');
        expect(localStorage.getItem(HELD_KEY)).toBeNull();
      },
    );

    it.each([
      ['once the organizer has voted', { voters: 2, organizerVote: own }, 'No puedo'],
      ['where the email finds the vote', { voterIdentity: 'verified' }, 'Disponible'],
    ] as const)('leaves alone one that counts beside, %s', async (_when, changes, answer) => {
      await shown({ ...cena, ...changes });
      await heldVote({ name: 'Pietro', votes: { [july10.id]: 'preferred' } });

      expect(answers()[0]).toBe(`viernes, 10 de julio: ${answer}`);
      expect(localStorage.getItem(HELD_KEY)).toBe(HELD);
    });

    it('does not take it with nobody signed in', async () => {
      await shown(cena, null);
      await heldVote(held);

      expect(answers()[0]).toBe('viernes, 10 de julio: Disponible');
    });

    it('waits for it, and offers to try again when it cannot be read', async () => {
      await shown();
      expect(page().querySelector('app-loading-state')).not.toBeNull();
      await heldVote(null, 500);

      await press('Reintentar');
      await heldVote(held);
      await ownerAsked(true);

      expect(answers()[0]).toBe('viernes, 10 de julio: No puedo');
    });
  });
});
