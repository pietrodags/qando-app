import { TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { LandingWaves } from './landing-waves';

describe('LandingWaves', () => {
  it("is the app's waves, always moving, as green as it is told", () => {
    installTestScreen();
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    const fixture = TestBed.createComponent(LandingWaves);
    fixture.componentRef.setInput('green', 0.25);
    fixture.detectChanges();

    const waves = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      'app-waves-background',
    )!;
    expect(waves.style.getPropertyValue('--green')).toBe('0.25');
    expect(waves.querySelector('svg')).not.toBeNull();
    expect(waves.querySelector('button')).toBeNull();
  });
});
