import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { ConnectBlock } from './connect-block';
import styles from './connect-block.scss' with { loader: 'text' };

describe('ConnectBlock', () => {
  let fixture: ComponentFixture<ConnectBlock>;
  let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

  const ADDRESS = `${location.origin}/api/mcp`;

  beforeEach(() => {
    vi.useFakeTimers();
    writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    TestBed.configureTestingModule({
      imports: [ConnectBlock],
      providers: [provideI18n(), provideRouter([])],
    });
    fixture = TestBed.createComponent(ConnectBlock);
    document.body.append(element());
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function named(selector: string, name: string): HTMLElement | undefined {
    return [...element().querySelectorAll<HTMLElement>(selector)].find(
      (found) => found.textContent.trim() === name,
    );
  }

  function chatGpt(): HTMLButtonElement {
    return named('button', 'Conectar con ChatGPT') as HTMLButtonElement;
  }

  function help(): HTMLElement | null {
    const id = chatGpt().getAttribute('aria-controls') ?? '';
    return element().querySelector(`[id="${id}"]`);
  }

  function copyButton(): HTMLButtonElement {
    return help()!.querySelector('button')!;
  }

  function said(found: Element | null | undefined): string {
    return (found?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  async function press(target: HTMLElement): Promise<void> {
    target.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
  }

  function escape(from: HTMLElement): void {
    from.focus();
    from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('is a region the header can lead to, named by its heading', () => {
    const section = element().querySelector('section#ia')!;

    expect(section.getAttribute('tabindex')).toBe('-1');
    const title = element().querySelector(`[id="${section.getAttribute('aria-labelledby')}"]`);
    expect(title?.tagName).toBe('H2');
    expect(said(title)).toBe('O pídeselo a tu IA');
    expect(said(element().querySelector('.lead'))).toBe(
      'Conecta qando y organiza con tus palabras: la IA propone las fechas, crea el evento y te da el enlace para compartir.',
    );
    expect(element().querySelector('.lead strong')?.textContent).toBe('qando');
  });

  it("opens Claude's form with the connector filled in, on a page of its own", () => {
    const claude = named('a', 'Conectar con Claude') as HTMLAnchorElement;

    const form = new URL(claude.href);
    expect(form.origin + form.pathname).toBe('https://claude.ai/customize/connectors');
    expect(Object.fromEntries(form.searchParams)).toEqual({
      modal: 'add-custom-connector',
      connectorName: 'qando',
      connectorUrl: ADDRESS,
    });
    expect(claude.target).toBe('_blank');
    expect(claude.rel).toBe('noopener');
  });

  it("shows each assistant's logo on its button", () => {
    const logo = (button: HTMLElement | undefined) => button?.querySelector('svg')?.classList[1];

    expect(logo(named('a', 'Conectar con Claude'))).toBe('claude');
    expect(logo(chatGpt())).toBe('chatgpt');
  });

  it('leads to the page that says how to connect and what it can do', () => {
    const more = named('a', 'Cómo se conecta y qué puede hacer');

    expect(more?.getAttribute('href')).toBe('/assistants');
  });

  it('keeps the help for ChatGPT away until it is asked for', () => {
    expect(chatGpt().getAttribute('aria-expanded')).toBe('false');
    expect(help()).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies the connector's address and says what to do with it in ChatGPT", async () => {
    await press(chatGpt());

    expect(writeText).toHaveBeenCalledExactlyOnceWith(ADDRESS);
    expect(chatGpt().getAttribute('aria-expanded')).toBe('true');
    expect(said(help()?.querySelector('.help-title'))).toBe('Cómo añadir qando a ChatGPT');
    expect([...help()!.querySelectorAll('li')].map(said)).toEqual([
      'Abre ChatGPT, pulsa + y elige «Añadir servidor MCP personalizado».',
      'Ponle de nombre «qando» y pega esta dirección, que ya está copiada:',
    ]);
    expect(said(help()?.querySelector('code'))).toBe(ADDRESS);
    expect(said(copyButton())).toBe('Copiada');
    const open = named('a', 'Abrir ChatGPT') as HTMLAnchorElement;
    expect(help()?.contains(open)).toBe(true);
    expect(open.href).toBe('https://chatgpt.com/plugins');
    expect(open.target).toBe('_blank');
    expect(open.rel).toBe('noopener');
  });

  it('offers to copy the address again a moment later', async () => {
    await press(chatGpt());

    vi.advanceTimersByTime(1799);
    fixture.detectChanges();
    expect(said(copyButton())).toBe('Copiada');
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(said(copyButton())).toBe('Copiar');

    await press(copyButton());
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS);
    expect(said(copyButton())).toBe('Copiada');
  });

  it('tells a screen reader of each copy, in a place that is there before the help', async () => {
    const status = element().querySelector('[role="status"]');
    expect(said(status)).toBe('');

    await press(chatGpt());
    expect(said(status)).toBe('Copiada');

    vi.advanceTimersByTime(1800);
    fixture.detectChanges();
    expect(said(status)).toBe('');
    await press(copyButton());
    expect(said(status)).toBe('Copiada');
  });

  it('counts the moment from the last copy', async () => {
    await press(chatGpt());
    vi.advanceTimersByTime(1000);
    await press(copyButton());

    vi.advanceTimersByTime(1799);
    fixture.detectChanges();
    expect(said(copyButton())).toBe('Copiada');
  });

  it('where the browser refuses to copy, does not say that the address is copied', async () => {
    writeText.mockRejectedValue(new Error('denied'));

    await press(chatGpt());

    expect(said(copyButton())).toBe('Copiar');
    expect(said(help()!.querySelectorAll('li')[1])).toBe(
      'Ponle de nombre «qando» y pega esta dirección:',
    );

    writeText.mockResolvedValue();
    await press(copyButton());
    expect(said(copyButton())).toBe('Copiada');
    expect(said(help()!.querySelectorAll('li')[1])).toBe(
      'Ponle de nombre «qando» y pega esta dirección, que ya está copiada:',
    );
  });

  it('puts the help away pressing the button again, without copying', async () => {
    await press(chatGpt());
    await press(chatGpt());

    expect(help()).toBeNull();
    expect(chatGpt().getAttribute('aria-expanded')).toBe('false');
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('puts the help away with Escape, the focus back on its button', async () => {
    await press(chatGpt());

    escape(copyButton());

    expect(help()).toBeNull();
    expect(document.activeElement).toBe(chatGpt());
  });

  it('leaves the focus where it is on an Escape with no help to put away', () => {
    const claude = named('a', 'Conectar con Claude') as HTMLAnchorElement;

    escape(claude);

    expect(document.activeElement).toBe(claude);
  });

  it('keeps the help while it is pressed or holds the focus', async () => {
    await press(chatGpt());

    await press(help()!.querySelector('code')!);
    copyButton().focus();
    fixture.detectChanges();

    expect(help()).not.toBeNull();
  });

  it('keeps the help when a press on its words gives the focus to the section', async () => {
    await press(chatGpt());

    element().querySelector<HTMLElement>('section')!.focus();
    fixture.detectChanges();

    expect(help()).not.toBeNull();
  });

  it.each([
    [
      'a press',
      (elsewhere: HTMLElement) => {
        elsewhere.click();
      },
    ],
    [
      'the focus',
      (elsewhere: HTMLElement) => {
        elsewhere.focus();
      },
    ],
  ])('puts the help away with %s elsewhere', async (_what, go) => {
    await press(chatGpt());

    go(named('a', 'Conectar con Claude')!);
    fixture.detectChanges();

    expect(help()).toBeNull();
  });

  it('shows a chat as an example, which is nothing to a screen reader', () => {
    const chat = element().querySelector('.chat')!;

    expect(chat.getAttribute('aria-hidden')).toBe('true');
    expect([...chat.querySelectorAll('.bubble')].map(said)).toEqual([
      'Organiza una cena con los del equipo la semana que viene, de martes a jueves por la noche.',
      'Hecho. He creado «Cena del equipo» con el martes 14, el miércoles 15 y el jueves 16, a las 21:00. Comparte este enlace para que voten: qando.app/vote/…',
    ]);
    expect(chat.querySelector('img')?.getAttribute('src')).toBe('/icon.png');
  });

  it('once gone, leaves no wait running', async () => {
    await press(chatGpt());

    fixture.destroy();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('gone while the address is being copied, starts no wait', async () => {
    chatGpt().click();

    fixture.destroy();
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});
