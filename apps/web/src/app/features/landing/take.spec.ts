import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Take } from './take';

@Component({
  imports: [Take],
  template: `<p *appTake="take()">{{ word() }}</p>`,
})
class Host {
  readonly take = signal(0);
  readonly word = signal('one');
}

describe('Take', () => {
  it('makes what it is on again at each take, and only then', () => {
    const fixture = TestBed.createComponent(Host);
    const paragraphs = (): HTMLElement[] => [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('p'),
    ];
    fixture.detectChanges();
    const first = paragraphs();
    expect(first).toHaveLength(1);

    fixture.componentInstance.word.set('two');
    fixture.detectChanges();
    expect(paragraphs()).toEqual(first);
    expect(first[0]?.textContent).toBe('two');

    fixture.componentInstance.take.set(1);
    fixture.detectChanges();
    expect(paragraphs()).toHaveLength(1);
    expect(paragraphs()[0]).not.toBe(first[0]);
  });
});
