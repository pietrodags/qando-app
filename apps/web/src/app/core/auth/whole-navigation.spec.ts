import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WholeNavigation } from './whole-navigation';

describe('WholeNavigation', () => {
  afterEach(() => {
    history.replaceState(null, '', location.pathname);
  });

  it('opens the address in the browser, in place of the page it leaves', () => {
    const pages = history.length;

    // Within the page, the only navigation the tests' browser makes.
    TestBed.inject(WholeNavigation).replaceWith('#next');

    expect(location.hash).toBe('#next');
    expect(history.length).toBe(pages);
  });

  it('opens the address after the page it leaves, for the browser to go back to it', () => {
    const pages = history.length;

    TestBed.inject(WholeNavigation).open('#further');

    expect(location.hash).toBe('#further');
    expect(history.length).toBe(pages + 1);
  });

  it('loads the page again', () => {
    const reload = vi.fn();
    TestBed.overrideProvider(DOCUMENT, { useValue: { location: { reload } } });

    TestBed.inject(WholeNavigation).reload();

    expect(reload).toHaveBeenCalledOnce();
  });
});
