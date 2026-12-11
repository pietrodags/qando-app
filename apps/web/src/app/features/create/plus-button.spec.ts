import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { PlusButton } from './plus-button';
import styles from './plus-button.scss' with { loader: 'text' };

describe('PlusButton', () => {
  let fixture: ComponentFixture<PlusButton>;

  beforeEach(async () => {
    fixture = TestBed.createComponent(PlusButton);
    fixture.componentRef.setInput('label', 'Guardar una hora');
    fixture.componentRef.setInput('pressed', false);
    await fixture.whenStable();
  });

  function button(): HTMLButtonElement {
    return (fixture.nativeElement as HTMLElement).querySelector('button')!;
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('is a button with its name, which says whether it is pressed', async () => {
    expect(button().type).toBe('button');
    expect(button().getAttribute('aria-label')).toBe('Guardar una hora');
    expect(button().getAttribute('aria-pressed')).toBe('false');

    fixture.componentRef.setInput('pressed', true);
    await fixture.whenStable();
    expect(button().getAttribute('aria-pressed')).toBe('true');
  });

  it('tells each press', () => {
    const toggled = vi.fn();
    fixture.componentInstance.toggled.subscribe(toggled);

    button().click();

    expect(toggled).toHaveBeenCalledOnce();
  });
});
