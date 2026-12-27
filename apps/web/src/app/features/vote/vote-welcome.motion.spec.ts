import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PublicEvent } from '@qando/contracts';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion } from '../../shared/ui/motion';
import { type VoteNotice, VoteWelcome } from './vote-welcome';

const cenaDeVerano: PublicEvent = {
  title: 'Cena de verano',
  organizerName: 'pietro',
  note: null,
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  anonymous: false,
  voterIdentity: 'named',
  state: 'open',
  options: [
    {
      id: '6f1c2a0e-0000-4000-8000-000000000001',
      dates: { kind: 'single', date: '2026-07-06' },
      time: null,
    },
  ],
  confirmedOption: null,
};

describe('The motion of the welcome step', () => {
  let clock: MotionClock;
  let fixture: ComponentFixture<VoteWelcome>;

  beforeEach(() => {
    installTestScreen({ '(min-width: 650px)': true });
    TestBed.configureTestingModule({
      providers: [provideI18n(), provideRouter([])],
      // A part that leaves is held on the page by Angular's leave animations, off in tests by
      // default.
      animationsEnabled: true,
    });
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
    vi.restoreAllMocks();
  });

  async function render(notice: VoteNotice | null): Promise<void> {
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    fixture = TestBed.createComponent(VoteWelcome);
    fixture.componentRef.setInput('event', cenaDeVerano);
    fixture.componentRef.setInput('notice', notice);
    await fixture.whenStable();
  }

  async function tell(notice: VoteNotice | null): Promise<void> {
    fixture.componentRef.setInput('notice', notice);
    await fixture.whenStable();
  }

  function find(selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
  }

  it('unfolds the notice that the options changed as it comes', async () => {
    await render(null);

    await tell('optionsChanged');

    expect(find('.notices')?.style.height).toBe('0px');
    clock.advance(400);
    expect(find('.notices')?.getAttribute('style') ?? '').toBe('');
  });

  it('folds it as it goes, telling it until it has gone', async () => {
    await render('optionsChanged');

    await tell(null);

    expect(find('.notices')?.textContent).toContain('Las opciones han cambiado');
    clock.advance(400);
    await vi.waitFor(() => {
      expect(find('.notices')).toBeNull();
    });
  });

  it('puts it in place of "Ya has votado" by cut where it is as tall', async () => {
    await render('alreadyVoted');
    const voted = find('.notice');

    await tell('optionsChanged');

    expect(voted?.isConnected).toBe(false);
    expect(find('.notice')?.textContent).toContain('Las opciones han cambiado');
  });

  it('crossfades it with "Ya has votado" where their heights differ', async () => {
    await render('alreadyVoted');
    installHeights();
    find('.notice')?.setAttribute('data-height', '60');
    const voted = find('.notice');

    await tell('optionsChanged');

    expect(voted?.isConnected).toBe(true);
    expect(voted?.inert).toBe(true);
    clock.advance(400);
    await vi.waitFor(() => {
      expect(voted?.isConnected).toBe(false);
    });
  });
});
