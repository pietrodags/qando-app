import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ManagedEvent } from '@qando/contracts/management';
import type { Option } from '@qando/contracts/public-events';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { FinalDate } from './final-date';

const july10: Option = {
  id: '6f1c2a0e-0000-4000-8000-000000000002',
  dates: { kind: 'single', date: '2026-07-10' },
  time: null,
};

const cena: ManagedEvent = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [july10],
  confirmedOption: null,
  voterIdentity: 'named',
  voterList: null,
  voters: 2,
  organizerVote: null,
  recommendedOptionIds: [july10.id],
  participationId: 'k3Jd9aB2cD4eF6gH8iJ0kL',
  resultsId: 'Qw7p2aB2cD4eF6gH8iJ0kL',
  emails: [],
};

describe('The motion of FinalDate', () => {
  let fixture: ComponentFixture<FinalDate>;
  let clock: MotionClock;
  let resizes: TestResizeObserver;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [FinalDate],
      providers: [provideI18n(), provideRouter([])],
      // What leaves is held on the page by Angular's leave animations, off in tests by default.
      animationsEnabled: true,
    });
    installTestScreen();
    clock = installMotionClock();
    resizes = installResizeObserver();
    await TestBed.inject(Motion).load();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  it('fades the confirmed date in over the choice in a brief crossfade', async () => {
    fixture = TestBed.createComponent(FinalDate);
    fixture.componentRef.setInput('event', cena);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const choice = element.querySelector('app-manage-section');

    fixture.componentRef.setInput('event', {
      ...cena,
      state: 'confirmed',
      confirmedOption: july10,
    });
    await fixture.whenStable();

    expect(choice?.isConnected).toBe(true);
    expect(element.querySelector('.confirmed-part')).not.toBeNull();
    clock.advance(100);
    await vi.waitFor(() => {
      expect(choice?.isConnected).toBe(false);
    });
  });
});
