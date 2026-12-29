import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { PrivacyPage } from './privacy-page';
import pageStyles from './privacy-page.scss' with { loader: 'text' };

describe('PrivacyPage', () => {
  async function render(): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [PrivacyPage],
      providers: [provideI18n(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(PrivacyPage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const text = (element: Element | null | undefined): string =>
    (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('styles itself only with design tokens', () => {
    expect(literalValues(pageStyles)).toEqual([]);
  });

  it('says who offers qando and where to write about one’s data', async () => {
    const element = await render();

    expect(text(element.querySelector('h1'))).toBe('Privacidad y condiciones');
    expect(text(element.querySelector('.updated'))).toBe(
      'Última actualización: 29 de diciembre de 2026',
    );
    const intro = element.querySelector('.intro');
    expect(text(intro)).toBe(
      'qando lo ofrece Pietro D’Agostino. Para cualquier pregunta sobre tus datos, escribe a privacidad@qando.app.',
    );
    expect(intro?.querySelector('a')?.getAttribute('href')).toBe('mailto:privacidad@qando.app');
  });

  it('marks its text for the shared style of the catalogue’s links, out of reach of its own', async () => {
    const element = await render();

    expect(element.querySelector('article')?.hasAttribute('data-text-links')).toBe(true);
  });

  it('covers privacy first, then the terms, each part under its own heading', async () => {
    const element = await render();

    const headings = [...element.querySelectorAll('h2, h3')].map(
      (heading) => `${heading.tagName} ${text(heading)}`,
    );
    expect(headings).toEqual([
      'H2 Privacidad',
      'H3 Qué guarda qando',
      'H3 Para qué',
      'H3 Cuánto tiempo',
      'H3 Quién más los trata',
      'H3 Asistentes de IA',
      'H3 Cookies',
      'H3 Ver o borrar tus datos',
      'H2 Condiciones de uso',
    ]);
  });

  it('says what a connected assistant can see and do, what qando keeps of it and how to disconnect it', async () => {
    const element = await render();

    expect([...element.querySelectorAll('.assistants li')].map(text)).toEqual([
      'Si conectas un asistente de IA a tu cuenta, por ejemplo Claude o ChatGPT, puede hacer por ti casi todo lo que haces en qando: ver tus eventos con sus votos, crear eventos, votar en ellos, cambiar el plazo, cerrar la votación, confirmar la fecha y cancelar un evento. No puede votar en los eventos de otras personas, cambiar las fechas propuestas ni eliminar tu cuenta.',
      'Lo que lee de tus eventos, también los nombres y las respuestas de quienes votan, lo trata la empresa del asistente (Anthropic en Claude, OpenAI en ChatGPT) según sus propias condiciones.',
      'qando guarda qué asistente conectaste y cuándo, y los accesos que le da. Caducan: si pasa 30 días sin usar qando, tendrás que conectarlo otra vez.',
      'Desconéctalo cuando quieras en «Apps conectadas», en el menú de tu cuenta: deja de tener acceso al momento. Cerrar sesión en qando no lo desconecta; eliminar tu cuenta, sí.',
    ]);
    expect(text(element.querySelector('.assistants li strong'))).toBe(
      'Si conectas un asistente de IA',
    );
  });

  it('says how long qando keeps what, as it deletes it', async () => {
    const element = await render();

    const periods = [...element.querySelectorAll('.periods li')].map(text);
    expect(periods).toEqual([
      'Un evento, con sus fechas y sus votos, se borra 6 meses después de su fecha: el último día de la fecha confirmada o, si no se confirmó ninguna, el fin del plazo para votar.',
      'Al cancelar un evento se borran al momento sus fechas y sus votos; su título, 6 meses después.',
      'Tu cuenta se borra cuando no tiene ningún evento y llevas 6 meses sin usarla.',
      'El código para entrar caduca a los 10 minutos, y la sesión, a los 90 días sin usarla.',
      'Los emails que nos escribes se borran un año después del último mensaje.',
    ]);
  });

  it('names everyone else who handles the data, the language model and its 55 days included', async () => {
    const element = await render();

    const others = [...element.querySelectorAll('.others li strong')].map(text);
    expect(others).toEqual(['Render', 'Scaleway', 'Cloudflare', 'OVHcloud', 'Google', 'Google']);
    expect(text(element.querySelector('.others'))).toContain(
      'Google la conserva 55 días para detectar abusos y puede tratarla fuera de la Unión Europea.',
    );
  });

  it('says what a sign-in with Google gives qando, what Google learns and how to take it back', async () => {
    const element = await render();

    const kept = [...element.querySelectorAll('.kept li')].map(text);
    expect(kept).toHaveLength(3);
    expect(kept[1]).toBe(
      'Si entras con Google: además, el identificador de tu cuenta de Google, para reconocerte la próxima vez. Google nos dice tu email y tu nombre; también nos envía tu apellido y tu foto, que no guardamos. Nunca vemos tu contraseña ni nada más de tu cuenta de Google. Si allí cambias de email, el de qando cambia la próxima vez que entres con Google.',
    );
    expect([...element.querySelectorAll('.kept li strong')].map(text)).toEqual([
      'Si organizas un evento:',
      'Si entras con Google:',
      'Si votas:',
    ]);
    expect([...element.querySelectorAll('.others li')].map(text)).toContain(
      'Google, si entras con tu cuenta de Google, sabe que usas qando y cuándo entras. De tus eventos no recibe nada por ello. Puedes retirarle el permiso a qando en los ajustes de tu cuenta de Google.',
    );
    expect(text(element.querySelector('.purpose'))).toContain('para que entres en tu cuenta,');
  });

  it('counts the cookies, the one of a sign-in with Google among them', async () => {
    const element = await render();

    expect(text(element.querySelector('.cookies'))).toBe(
      'qando usa dos cookies cuando entras en tu cuenta: la de tu sesión, para no pedirte que entres cada vez, y otra que dice que has entrado, con un código al azar distinto cada vez, para abrirte qando sin pasar por la página de presentación y para que, al cerrar sesión, no se queden en el navegador los enlaces de los eventos que gestionas. Las dos se borran al cerrar sesión. Si entras con Google, hay una tercera mientras vas a Google y vuelves, de 5 minutos como mucho. No hay cookies de publicidad ni de analítica, y nada te sigue por otras webs. Tu navegador también recuerda los enlaces de los eventos que gestionas y de tus votos, para que puedas volver a ellos.',
    );
  });

  it('says who keeps the emails sent to each of qando’s addresses, and where', async () => {
    const element = await render();

    const others = [...element.querySelectorAll('.others li')];
    expect(others.map(text)).toEqual(
      expect.arrayContaining([
        'Cloudflare gestiona el dominio qando.app.',
        'OVHcloud guarda en Francia los emails que envías a privacidad@qando.app y a soporte@qando.app.',
      ]),
    );
    const mailbox = others.find((other) => text(other).startsWith('OVHcloud'));
    expect([...(mailbox?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toEqual([
      'mailto:privacidad@qando.app',
      'mailto:soporte@qando.app',
    ]);
  });

  it('says what is kept of a voter’s email, and how who voted with it has the vote deleted', async () => {
    const shown = text(await render());

    expect(shown).toContain('guardamos solo una huella');
    expect(shown).toContain(
      'Si votaste con tu email, qando no te da enlace privado: escríbenos desde ese email y envía el enlace para votar.',
    );
  });

  it('tells an organizer how to have only their own vote deleted', async () => {
    const element = await render();

    const organizer = element.querySelector('.rights li');
    expect(text(organizer)).toContain(
      'Si solo quieres borrar tu voto en un evento tuyo, escribe a privacidad@qando.app desde el email de tu cuenta y envía el enlace para votar.',
    );
    expect(organizer?.querySelector('a')?.getAttribute('href')).toBe('mailto:privacidad@qando.app');
  });

  it('tells a voter how to have their vote deleted, and where to complain', async () => {
    const element = await render();

    const rights = element.querySelector('.rights');
    expect(text(rights)).toContain(
      'escribe a privacidad@qando.app con tu enlace privado (el que te da qando al votar, para cambiar tu voto desde otro dispositivo), o bien con el enlace para votar y tu nombre tal como lo escribiste.',
    );
    const complaint = [...(rights?.querySelectorAll('a') ?? [])].at(-1);
    expect(text(complaint)).toBe('aepd.es');
    expect(complaint?.getAttribute('href')).toBe('https://www.aepd.es');
  });

  it('ends with short terms of use', async () => {
    const element = await render();

    expect([...element.querySelectorAll('.terms li')].map(text)).toEqual([
      'qando es gratis y se ofrece tal cual, sin garantías: puede tener errores, cambiar o dejar de funcionar, y un email puede no llegar.',
      'No lo uses para enviar spam, engañar o molestar a nadie, ni para nada ilegal. Los eventos o las cuentas que lo hagan se pueden borrar sin aviso.',
      'Lo que escribes en tus eventos es responsabilidad tuya.',
      'Esta página puede cambiar. La fecha de arriba dice cuándo cambió por última vez.',
    ]);
  });
});
