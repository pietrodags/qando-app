import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { Toaster } from '../../shared/ui/toast';
import { literalValues } from '../../../styles/token-usage';
import { AssistantsPage } from './assistants-page';
import pageStyles from './assistants-page.scss' with { loader: 'text' };

describe('AssistantsPage', () => {
  let fixture: ComponentFixture<AssistantsPage>;
  let element: HTMLElement;

  const ADDRESS = `${location.origin}/api/mcp`;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [AssistantsPage],
      providers: [provideI18n(), provideRouter([])],
    });
    fixture = TestBed.createComponent(AssistantsPage);
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  const text = (found: Element | null | undefined): string =>
    (found?.textContent ?? '').replace(/\s+/g, ' ').trim();

  const link = (name: string): HTMLAnchorElement =>
    [...element.querySelectorAll('a')].find((found) => text(found) === name)!;

  const under = (title: string): HTMLElement[] => {
    const pieces: HTMLElement[] = [];
    const heading = [...element.querySelectorAll('h2')].find((found) => text(found) === title);
    let next = heading?.nextElementSibling;
    while (next && next.tagName !== 'H2') {
      pieces.push(next as HTMLElement);
      next = next.nextElementSibling;
    }
    return pieces;
  };

  const items = (title: string): string[] =>
    under(title)
      .flatMap((piece) => [...piece.children])
      .map(text);

  it('styles itself only with design tokens', () => {
    expect(literalValues(pageStyles)).toEqual([]);
  });

  it('says what an assistant does with qando, then each thing under its own heading', () => {
    expect(text(element.querySelector('h1'))).toBe('qando en tu IA');
    expect(text(element.querySelector('.lead'))).toBe(
      'Conecta qando a Claude o ChatGPT y organiza con tus palabras: el asistente lee las fechas que le dices, crea el evento, te da el enlace para que el grupo vote y te cuenta cómo va la votación. Es gratis.',
    );
    expect([...element.querySelectorAll('h2')].map(text)).toEqual([
      'Cómo conectarlo',
      'Qué le puedes pedir',
      'Qué puede hacer y qué no',
      'Si algo no va',
      'Tus datos',
      'Ayuda',
    ]);
  });

  it('leads to Claude with the connector filled in, on a page of its own', () => {
    const claude = link('Conectar con Claude');

    const form = new URL(claude.href);
    expect(form.origin + form.pathname).toBe('https://claude.ai/customize/connectors');
    expect(form.searchParams.get('connectorUrl')).toBe(ADDRESS);
    expect(claude.target).toBe('_blank');
    expect(claude.rel).toBe('noopener');
    expect(claude.querySelector('svg')?.classList).toContain('claude');
  });

  it('gives the address to paste in ChatGPT, and the way there', () => {
    expect(text(element.querySelector('code'))).toBe(ADDRESS);
    const chatGpt = link('Abrir ChatGPT');
    expect(chatGpt.href).toBe('https://chatgpt.com/plugins');
    expect(chatGpt.target).toBe('_blank');
    expect(chatGpt.rel).toBe('noopener');
  });

  it('copies the address and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const copy = element.querySelector('button')!;
    expect(text(copy)).toBe('Copiar');
    copy.click();
    await fixture.whenStable();

    expect(writeText).toHaveBeenCalledExactlyOnceWith(ADDRESS);
    expect(TestBed.inject(Toaster).message()).toBe('Enlace copiado');
  });

  it('says how to connect in three steps, each assistant with its own way in', () => {
    const steps = [...element.querySelectorAll('ol > li')];

    expect(steps.map((step) => text(step.querySelector('strong')))).toEqual([
      'Añade qando a tu asistente.',
      'Entra en qando',
      'Pulsa «Permitir».',
    ]);
    expect([...steps[0]!.querySelectorAll('p')].map(text)).toEqual([
      'En Claude, pulsa el botón: se abre con qando ya escrito y solo tienes que confirmar.',
      'En ChatGPT, pulsa + y elige «Añadir servidor MCP personalizado». Ponle de nombre «qando» y pega esta dirección:',
    ]);
    expect(steps.slice(1).map(text)).toEqual([
      'Entra en qando con tu email y el código que te enviamos. Si es la primera vez, tu cuenta se crea sola.',
      'Pulsa «Permitir». Ya puedes volver a tu asistente y pedirle lo que necesites.',
    ]);
  });

  it('gives examples of what to ask for, each with what comes of it', () => {
    expect(items('Qué le puedes pedir')).toEqual([
      '«Organiza una cena con los del equipo la semana que viene, de martes a jueves por la noche.» Te enseña las fechas que ha leído, crea el evento y te da el enlace para compartir.',
      '«Vota por mí en la cena del equipo: el miércoles no puedo y prefiero el jueves.» Envía tu voto, que cuenta como uno más. Puedes cambiarlo mientras la votación esté abierta.',
      '«¿Cómo va la votación de la cena del equipo?» Te dice cuántas personas han votado y qué fecha va ganando.',
      '«Da tres días más para votar la cena del equipo.» Cambia el plazo y, si la votación estaba cerrada, la reabre.',
      '«Confirma el jueves para la cena del equipo.» Te explica qué pasará y la confirma cuando dices que sí.',
    ]);
  });

  it('says what it can do, what it asks before and what it cannot do', () => {
    expect(items('Qué puede hacer y qué no')).toEqual([
      'Puede ver tus eventos con sus votos, crear eventos, votar en ellos, cambiar el plazo, cerrar la votación, confirmar la fecha y cancelar un evento.',
      'Confirmar una fecha y cancelar un evento son definitivos, así que qando le pide al asistente que te pregunte antes.',
      'No puede votar en los eventos de otras personas, cambiar las fechas propuestas ni eliminar tu cuenta. Eso se hace en qando.',
    ]);
  });

  it('says what to do when something fails', () => {
    expect(items('Si algo no va')).toEqual([
      'El asistente ha perdido el acceso a qando. Caduca si pasas 30 días sin usarlo. Conéctalo otra vez.',
      'No te llega el código. Revisa la carpeta de spam o pide otro.',
      '«Esta solicitud ha caducado». Vuelve a tu asistente y empieza la conexión otra vez.',
      'No entiende una fecha. Dile el día y la hora completos, por ejemplo «el viernes de la semana que viene a las 21:00».',
      'No sabes si el evento se ha creado. Pregúntale «¿qué eventos tengo en qando?» antes de crearlo otra vez.',
    ]);
  });

  it('says who handles what the assistant reads and how to disconnect it', () => {
    expect(under('Tus datos').map(text)).toEqual([
      'Lo que el asistente lee de tus eventos lo trata su empresa (Anthropic en Claude, OpenAI en ChatGPT) según sus condiciones. Lo explicamos en Privacidad y condiciones.',
      'Para desconectarlo, abre «Apps conectadas» en el menú de tu cuenta: deja de tener acceso al momento.',
    ]);
    expect(link('Privacidad y condiciones').getAttribute('href')).toBe('/privacy');
  });

  it('ends with where to write for help', () => {
    expect(under('Ayuda').map(text)).toEqual([
      'Para una duda, un fallo o un problema de seguridad, escribe a soporte@qando.app.',
    ]);
    expect(link('soporte@qando.app').getAttribute('href')).toBe('mailto:soporte@qando.app');
  });

  it('marks its text for the shared style of the catalogue’s links, out of reach of its own', () => {
    expect(element.querySelector('article')?.hasAttribute('data-text-links')).toBe(true);
  });
});
