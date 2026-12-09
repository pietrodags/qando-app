import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { provideI18n } from './core/i18n/provide-i18n';
import { installTestScreen } from '../test/media-queries';

@Component({ template: 'A page of the app' })
class AppPage {}

@Component({ template: 'A page with a frame of its own' })
class FramedPage {}

describe('App', () => {
  async function render(): Promise<HTMLElement> {
    installTestScreen();
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideI18n(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the header above the routed page', async () => {
    const element = await render();

    const header = element.querySelector('app-header');
    expect(header).not.toBeNull();
    expect(header?.nextElementSibling?.tagName).toBe('ROUTER-OUTLET');
  });

  it('has a place for the short messages of any page', async () => {
    const element = await render();

    expect(element.querySelector('app-toast [role="status"]')).not.toBeNull();
  });

  it('draws the waves behind every page, last in the reading order so its button comes after the page', async () => {
    const element = await render();

    expect(element.lastElementChild?.tagName).toBe('APP-WAVES-BACKGROUND');
  });

  describe('on a page that brings its own header and background', () => {
    let fixture: ComponentFixture<App>;
    let element: HTMLElement;
    let arrive: () => void;

    beforeEach(() => {
      installTestScreen();
      const downloaded = new Promise<void>((resolve) => {
        arrive = resolve;
      });
      TestBed.configureTestingModule({
        imports: [App],
        providers: [
          provideI18n(),
          provideRouter([
            { path: 'page', component: AppPage },
            { path: 'framed', data: { ownFrame: true }, component: FramedPage },
            {
              path: 'slow-framed',
              data: { ownFrame: true },
              loadComponent: () => downloaded.then(() => FramedPage),
            },
            {
              path: 'broken-framed',
              data: { ownFrame: true },
              loadComponent: () => Promise.reject(new Error('not downloaded')),
            },
            { path: 'slow-page', loadComponent: () => downloaded.then(() => AppPage) },
          ]),
        ],
      });
      fixture = TestBed.createComponent(App);
      element = fixture.nativeElement as HTMLElement;
    });

    async function open(url: string): Promise<void> {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    }

    /** Not `whenStable`, which waits for the page being downloaded. */
    async function aMoment(): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    }

    function frame(): string[] {
      return ['app-header', 'app-waves-background'].filter((part) => element.querySelector(part));
    }

    it('shows neither the header nor the waves of the app, and keeps the place of the short messages', async () => {
      await open('/framed');

      expect(element.textContent).toContain('A page with a frame of its own');
      expect(frame()).toEqual([]);
      expect(element.querySelector('app-toast')).not.toBeNull();
    });

    it('shows them again on the next page of the app, and takes them away coming back', async () => {
      await open('/framed');
      await open('/page');
      expect(frame()).toEqual(['app-header', 'app-waves-background']);

      await open('/framed');
      expect(frame()).toEqual([]);
    });

    it('never shows them while the first page opened is still being downloaded', async () => {
      const opened = open('/slow-framed');
      await aMoment();
      expect(element.textContent).not.toContain('A page with a frame of its own');
      expect(frame()).toEqual([]);

      arrive();
      await opened;
      expect(frame()).toEqual([]);
    });

    it('shows them when the first page opened could not be downloaded', async () => {
      await expect(open('/broken-framed')).rejects.toThrow('not downloaded');
      await fixture.whenStable();

      expect(frame()).toEqual(['app-header', 'app-waves-background']);
    });

    it('leaves the page on screen as it is until the one that follows it has been downloaded', async () => {
      await open('/framed');
      const opened = open('/slow-page');
      await aMoment();
      expect(element.textContent).toContain('A page with a frame of its own');
      expect(frame()).toEqual([]);

      arrive();
      await opened;
      expect(element.textContent).toContain('A page of the app');
      expect(frame()).toEqual(['app-header', 'app-waves-background']);
    });

    it('keeps the header and the waves on a page of the app until the one that brings its own has been downloaded', async () => {
      await open('/page');
      const opened = open('/slow-framed');
      await aMoment();
      expect(frame()).toEqual(['app-header', 'app-waves-background']);

      arrive();
      await opened;
      expect(frame()).toEqual([]);
    });
  });
});
