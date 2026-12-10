import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ClearCorners } from './clear-corners';

@Component({
  imports: [ClearCorners],
  template: `<div id="block" appClearCorners></div>
    <div id="stage" appClearCorners [from]="0"></div>`,
})
class Host {}

describe('ClearCorners', () => {
  let fixture: ComponentFixture<Host>;
  let tops: Record<string, number>;

  beforeEach(() => {
    tops = { block: 60, stage: 0 };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return new DOMRect(0, tops[this.id], 390, 700);
    });
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function at(top: number, event = 'scroll'): void {
    tops = { block: top, stage: top };
    window.dispatchEvent(new Event(event));
  }

  function drawn(id: string): { under: boolean; up: string } {
    const { classList, style } = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `#${id}`,
    )!;
    return { under: classList.contains('under'), up: style.getPropertyValue('--up') };
  }

  it('leaves what starts under the corners as it is', () => {
    expect(drawn('block').under).toBe(false);
    expect(drawn('stage').under).toBe(false);
  });

  it('clears the corners of what goes up under them, as far as it has gone', () => {
    at(59.5);
    expect(drawn('block')).toEqual({ under: true, up: '-59.50px' });

    at(-120, 'resize');
    expect(drawn('block')).toEqual({ under: true, up: '120.00px' });

    at(60);
    expect(drawn('block').under).toBe(false);
  });

  it('waits for what is laid out under them to leave the top of the screen', () => {
    at(0);
    expect(drawn('stage').under).toBe(false);

    at(-1);
    expect(drawn('stage')).toEqual({ under: true, up: '1.00px' });
  });

  it('is done with what has left the screen', () => {
    at(-699);
    expect(drawn('block').under).toBe(true);

    at(-700);
    expect(drawn('block').under).toBe(false);
  });

  it('follows the page no more once it is gone', () => {
    const block = (fixture.nativeElement as HTMLElement).querySelector('#block')!;
    fixture.destroy();

    at(-120);

    expect(block.classList).not.toContain('under');
  });
});
