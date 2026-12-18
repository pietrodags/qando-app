import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion } from '../../shared/ui/motion';
import { VoteEnded } from './vote-ended';

describe('The motion of the card of an ended vote', () => {
  const closed = { kind: 'closed', title: 'Cena de verano', organizerName: 'ana' } as const;
  let clock: MotionClock;
  let fixture: ComponentFixture<VoteEnded>;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    installTestScreen();
    clock = installMotionClock();
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    fixture = TestBed.createComponent(VoteEnded);
    fixture.componentRef.setInput('ended', { ...closed, notice: null });
    await fixture.whenStable();
  });

  afterEach(() => {
    clock.uninstall();
  });

  it('unfolds the notice that comes once this browser’s vote has been read', async () => {
    fixture.componentRef.setInput('ended', { ...closed, notice: 'lateVote' });
    await fixture.whenStable();

    const notice = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.notice');
    expect(notice?.textContent).toContain('Tu voto no ha llegado a tiempo');
    expect(notice?.style.height).toBe('0px');
    clock.advance(400);
    expect(notice?.getAttribute('style') ?? '').toBe('');
  });
});
