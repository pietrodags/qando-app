import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { ShareLinks } from './share-links';
import shareStyles from './share-links.scss' with { loader: 'text' };
import { Toaster } from './toast';

const url = 'https://qando.app/results/Qw7p2';
const text = "Ya tenemos fecha para L'Antic: viernes 10 de julio";
const DISCORD = 'Copiar mensaje y abrir Discord';

describe('ShareLinks', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ShareLinks], providers: [provideI18n()] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const name of ['share', 'clipboard'] as const) {
      Reflect.deleteProperty(navigator, name);
    }
  });

  /** The row sharing `text` and the link, or the text alone when given none. */
  async function render(link: string | null = url): Promise<ComponentFixture<ShareLinks>> {
    const fixture = TestBed.createComponent(ShareLinks);
    fixture.componentRef.setInput('title', "L'Antic");
    fixture.componentRef.setInput('text', text);
    if (link !== null) fixture.componentRef.setInput('url', link);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<ShareLinks>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function link(fixture: ComponentFixture<ShareLinks>, title: string): HTMLAnchorElement {
    const found = element(fixture).querySelector<HTMLAnchorElement>(`a[title="${title}"]`);
    if (found === null) throw new Error(`No link ${title}`);
    return found;
  }

  function button(fixture: ComponentFixture<ShareLinks>, name: string): HTMLButtonElement {
    const found = Array.from(element(fixture).querySelectorAll('button')).find(
      (candidate) => (candidate.getAttribute('title') ?? candidate.textContent.trim()) === name,
    );
    if (found === undefined) throw new Error(`No button ${name}`);
    return found;
  }

  /** The names of the row's buttons and links, in their order. */
  function channels(fixture: ComponentFixture<ShareLinks>): string[] {
    return Array.from(element(fixture).querySelectorAll('.row > *')).map(
      (channel) => channel.getAttribute('title') ?? '',
    );
  }

  function toast(): string | null {
    return TestBed.inject(Toaster).message();
  }

  /** Presses Discord's icon: answers how the browser was asked to open a tab. */
  async function pressDiscord(fixture: ComponentFixture<ShareLinks>) {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    button(fixture, DISCORD).click();
    await fixture.whenStable();
    return open;
  }

  it('draws its icons at full size unless told to draw them small', async () => {
    const fixture = await render();
    const row = element(fixture).querySelector('.row');

    expect(row?.classList.contains('small')).toBe(false);

    fixture.componentRef.setInput('small', true);
    await fixture.whenStable();

    expect(row?.classList.contains('small')).toBe(true);
  });

  it('styles itself only with design tokens', () => {
    expect(literalValues(shareStyles)).toEqual([]);
  });

  it('opens WhatsApp in a new tab with the text and the link, the text as typed', async () => {
    const whatsapp = link(await render(), 'WhatsApp');

    expect(whatsapp.getAttribute('href')).toBe(
      `https://wa.me/?text=${encodeURIComponent(`${text}\n\n${url}`)}`,
    );
    expect(whatsapp.target).toBe('_blank');
    expect(whatsapp.rel).toBe('noopener');
    expect(whatsapp.getAttribute('aria-label')).toBe('WhatsApp');
  });

  it('opens Telegram in a new tab with the link and the text', async () => {
    const telegram = link(await render(), 'Telegram');

    expect(telegram.getAttribute('href')).toBe(
      `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
    );
    expect(telegram.target).toBe('_blank');
  });

  it('copies the message and opens Discord in a new tab, saying where to paste it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const fixture = await render();

    const open = await pressDiscord(fixture);

    // Discord has no address that opens it with a message written: the message is pasted.
    expect(open).toHaveBeenCalledExactlyOnceWith('https://discord.com/app', '_blank', 'noopener');
    expect(writeText).toHaveBeenCalledWith(`${text}\n\n${url}`);
    // The copy starts while the page still has the focus, before Discord's tab takes it.
    expect(writeText.mock.invocationCallOrder[0]).toBeLessThan(
      open.mock.invocationCallOrder[0] ?? 0,
    );
    expect(button(fixture, DISCORD).getAttribute('aria-label')).toBe(DISCORD);
    expect(toast()).toBe('Mensaje copiado: pégalo en Discord');
  });

  it('opens Discord saying nothing when the browser refuses to copy', async () => {
    const writeText = vi.fn(() => Promise.reject(new Error('denied')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const open = await pressDiscord(await render());

    expect(writeText).toHaveBeenCalled();
    expect(open).toHaveBeenCalledOnce();
    expect(toast()).toBeNull();
  });

  it('writes an email with the title as subject, in the same tab', async () => {
    const email = link(await render(), 'Email');

    expect(email.getAttribute('href')).toBe(
      `mailto:?subject=${encodeURIComponent("L'Antic")}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
    );
    expect(email.target).toBe('');
  });

  it('copies the link and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const fixture = await render();

    button(fixture, 'Copiar enlace').click();
    await fixture.whenStable();

    expect(writeText).toHaveBeenCalledWith(url);
    expect(toast()).toBe('Enlace copiado');
  });

  it('says nothing when the browser refuses to copy', async () => {
    const writeText = vi.fn(() => Promise.reject(new Error('denied')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const fixture = await render();

    button(fixture, 'Copiar enlace').click();
    await fixture.whenStable();

    expect(toast()).toBeNull();
  });

  it("puts the device's share sheet in the middle of the row when it has one", async () => {
    Object.defineProperty(navigator, 'share', { value: vi.fn(), configurable: true });

    expect(channels(await render())).toEqual([
      'WhatsApp',
      DISCORD,
      'Telegram',
      'Compartir',
      'Email',
      'Copiar enlace',
    ]);
  });

  it('leaves the share sheet out of the row on a device with none', async () => {
    expect(channels(await render())).toEqual([
      'WhatsApp',
      DISCORD,
      'Telegram',
      'Email',
      'Copiar enlace',
    ]);
  });

  it("opens the device's share sheet with the title, the text and the link", async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    const fixture = await render();

    button(fixture, 'Compartir').click();
    await fixture.whenStable();

    expect(share).toHaveBeenCalledWith({ title: "L'Antic", text, url });
    expect(toast()).toBeNull();
  });

  it('says nothing when the share sheet is closed or fails', async () => {
    const share = vi.fn(() => Promise.reject(new DOMException('Cancelled', 'AbortError')));
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    const fixture = await render();

    button(fixture, 'Compartir').click();
    await fixture.whenStable();

    expect(toast()).toBeNull();
  });

  describe('with no link, a message alone', () => {
    it('opens WhatsApp, Telegram and the email with the text alone', async () => {
      const fixture = await render(null);

      expect(link(fixture, 'WhatsApp').getAttribute('href')).toBe(
        `https://wa.me/?text=${encodeURIComponent(text)}`,
      );
      // Telegram shares an address: the text takes its place.
      expect(link(fixture, 'Telegram').getAttribute('href')).toBe(
        `https://t.me/share/url?url=${encodeURIComponent(text)}`,
      );
      expect(link(fixture, 'Email').getAttribute('href')).toBe(
        `mailto:?subject=${encodeURIComponent("L'Antic")}&body=${encodeURIComponent(text)}`,
      );
    });

    it('copies the message alone for Discord', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

      await pressDiscord(await render(null));

      expect(writeText).toHaveBeenCalledWith(text);
      expect(toast()).toBe('Mensaje copiado: pégalo en Discord');
    });

    it('copies the message and says so', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const fixture = await render(null);

      const copy = button(fixture, 'Copiar mensaje');
      copy.click();
      await fixture.whenStable();

      expect(copy.getAttribute('aria-label')).toBe('Copiar mensaje');
      expect(writeText).toHaveBeenCalledWith(text);
      expect(toast()).toBe('Mensaje copiado');
    });

    it("opens the device's share sheet with the title and the text, and no link", async () => {
      const share = vi.fn<(data: ShareData) => Promise<void>>(() => Promise.resolve());
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      const fixture = await render(null);

      button(fixture, 'Compartir').click();
      await fixture.whenStable();

      expect(share.mock.calls[0]?.[0]).toStrictEqual({ title: "L'Antic", text });
    });
  });
});
