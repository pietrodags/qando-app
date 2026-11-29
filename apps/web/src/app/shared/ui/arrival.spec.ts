import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Arrival } from './arrival';

@Component({
  imports: [Arrival],
  template: `@if (shown()) {
    <article class="card" appArrival><h1>Resultados</h1></article>
  }`,
})
class Host {
  readonly shown = signal(true);
}

@Component({
  imports: [Arrival],
  template: `<article class="card" appArrival>
    <h1>{{ title }}</h1>
  </article>`,
})
class StaticHost {
  readonly title = 'Privacidad';
}

describe('Arrival', () => {
  let fixture: ComponentFixture<Host>;

  function card(): HTMLElement {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.card');
    if (found === null) throw new Error('No card');
    return found;
  }

  /** The card's own animations still playing, as the browser would tell them. */
  function playing(card: HTMLElement, animations: number): void {
    Object.defineProperty(card, 'getAnimations', {
      configurable: true,
      value: () => Array.from({ length: animations }, () => ({}) as Animation),
    });
  }

  /** One of the card's animations, or one of `from`'s inside it, has ended. */
  function animationEnded(from: Element): void {
    from.dispatchEvent(new Event('animationend', { bubbles: true }));
    fixture.detectChanges();
  }

  beforeEach(() => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  it('is arriving as soon as the card is made, before its bindings are first set', () => {
    const made = TestBed.createComponent(StaticHost);
    const article = (made.nativeElement as HTMLElement).querySelector('.card');

    expect(article?.querySelector('h1')?.textContent).toBe('');
    expect(article?.classList).toContain('arriving');
  });

  it('is arriving from the moment it is put on the page', () => {
    expect(card().classList).toContain('arriving');
  });

  it('has arrived once its own animations have all ended', () => {
    playing(card(), 0);

    animationEnded(card());

    expect(card().classList).not.toContain('arriving');
  });

  it('is still arriving while one of its own animations plays on', () => {
    playing(card(), 1);

    animationEnded(card());

    expect(card().classList).toContain('arriving');
  });

  it("is still arriving when only a piece's animation has ended", () => {
    playing(card(), 0);

    animationEnded(card().querySelector('h1') ?? card());

    expect(card().classList).toContain('arriving');
  });

  it('has arrived at its first animation ended, in a browser that cannot list them', () => {
    animationEnded(card());

    expect(card().classList).not.toContain('arriving');
  });

  it('arrives again when it is put on the page again', () => {
    playing(card(), 0);
    animationEnded(card());

    fixture.componentInstance.shown.set(false);
    fixture.detectChanges();
    fixture.componentInstance.shown.set(true);
    fixture.detectChanges();

    expect(card().classList).toContain('arriving');
  });
});
