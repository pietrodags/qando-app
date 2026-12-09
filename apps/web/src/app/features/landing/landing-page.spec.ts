import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { LandingPage } from './landing-page';
import styles from './landing-page.scss' with { loader: 'text' };

@Component({ template: '' })
class Blank {}

describe('LandingPage', () => {
  let page: HTMLElement;

  beforeEach(async () => {
    installTestScreen();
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
    const harness = await RouterTestingHarness.create('/here?from=a-friend');
    page = harness.routeNativeElement!;
  });

  function said(found: Element | null | undefined): string {
    return (found?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('has the logo and the way to the block that connects an assistant in its header', () => {
    const header = page.querySelector('header')!;

    expect(header.querySelector('a img')?.getAttribute('alt')).toBe('qando');
    expect(header.querySelector('a:has(img)')?.getAttribute('href')).toBe('/');
    const link = header.querySelector('nav a');
    expect(said(link)).toBe('Conectar una IA');
    const block = page.querySelector('main section[tabindex="-1"]');
    expect(link?.getAttribute('href')).toBe(`/here?from=a-friend#${block?.id}`);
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
    expect(leading.map((link) => link.querySelector('svg')?.getAttribute('aria-hidden'))).toEqual([
      'true',
      undefined,
    ]);
    expect(leading[0]?.querySelector('.visually-hidden')).not.toBeNull();
    expect(leading[1]?.querySelector('.visually-hidden')).toBeNull();
  });

  it('connects an assistant, then ends', () => {
    expect([...page.querySelectorAll('main h2')].map(said)).toEqual([
      'O pídeselo a tu IA',
      'Pon fecha a tu próximo plan',
    ]);
  });

  it('has the way to the privacy page in its footer', () => {
    const link = page.querySelector('footer a');

    expect(said(link)).toBe('Privacidad y condiciones');
    expect(link?.getAttribute('href')).toBe('/privacy');
    expect(page.querySelector('footer img')?.getAttribute('alt')).toBe('');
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
});
