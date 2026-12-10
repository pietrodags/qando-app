import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { TypedText } from './typed-text';
import styles from './typed-text.scss' with { loader: 'text' };

@Component({
  imports: [TypedText],
  template: `<app-typed-text [text]="text()" [writing]="writing()" />`,
})
class Host {
  readonly text = signal('Mar');
  readonly writing = signal(false);
}

describe('TypedText', () => {
  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('shows what is written so far', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toBe('Mar');

    fixture.componentInstance.text.set('Marta');
    fixture.detectChanges();
    expect(element.textContent).toBe('Marta');
  });

  it('has its caret blinking only while it is being written', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const caret = (fixture.nativeElement as HTMLElement).querySelector('.caret')!;
    expect(caret.classList).not.toContain('blinking');

    fixture.componentInstance.writing.set(true);
    fixture.detectChanges();
    expect(caret.classList).toContain('blinking');
  });
});
