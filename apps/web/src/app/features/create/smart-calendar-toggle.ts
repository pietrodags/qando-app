import { Component, type ElementRef, input, output, viewChild } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { HoverTip } from '../../shared/ui/hover-tip';
import { Tooltip } from '../../shared/ui/tooltip';

@Component({
  selector: 'app-smart-calendar-toggle',
  imports: [HoverTip, Tooltip, TranslocoPipe],
  templateUrl: './smart-calendar-toggle.html',
  styleUrl: './smart-calendar-toggle.scss',
})
export class SmartCalendarToggle {
  /** The box they open is open. */
  readonly open = input.required<boolean>();
  /** They were pressed: opening and closing the box is the page's. */
  readonly pressed = output();

  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('sparkles');

  focus(): void {
    this.button().nativeElement.focus();
  }
}
