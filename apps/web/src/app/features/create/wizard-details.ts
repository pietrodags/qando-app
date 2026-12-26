import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  model,
  output,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, validate } from '@angular/forms/signals';
import { TranslocoPipe, translateSignal } from '@jsverse/transloco';
import { EVENT_TITLE_MAX_LENGTH, titleProblem } from '@qando/domain';
import { CharacterLimit } from '../../shared/ui/character-limit';
import { PageFocus } from '../../shared/ui/page-focus';
import type { EventDetails } from './wizard-draft';

/** From this width the keyboard no longer covers the page, so the title field takes the cursor. */
const AUTOFOCUS_QUERY = '(min-width: 650px)';

const MISSING = { TITLE_MISSING: 'titleMissing', TITLE_TOO_LONG: 'titleTooLong' } as const;

@Component({
  selector: 'app-wizard-details',
  imports: [CharacterLimit, FormField, FormRoot, TranslocoPipe],
  styleUrl: './wizard-details.scss',
  templateUrl: './wizard-details.html',
})
export class WizardDetails {
  readonly details = model.required<EventDetails>();
  readonly next = output();

  protected readonly fields = form(
    this.details,
    (path) => {
      validate(path.title, ({ value }) => {
        const problem = titleProblem(value());
        return problem ? { kind: problem.code } : null;
      });
    },
    // Only runs once nothing is missing: the arrow and Enter both submit the form.
    {
      submission: {
        action: () => {
          this.next.emit();
          return Promise.resolve(undefined);
        },
      },
    },
  );

  protected readonly titleMax = EVENT_TITLE_MAX_LENGTH;

  private readonly missingSentences = translateSignal(
    computed<string[]>(() => {
      const problem = titleProblem(this.details().title);
      return problem ? [`create.details.missing.${MISSING[problem.code]}`] : [];
    }),
  );

  protected readonly missing = computed<string>(() => this.missingSentences().join(' '));

  private readonly titleField = viewChild.required<ElementRef<HTMLInputElement>>('titleField');
  private readonly pageFocus = inject(PageFocus);

  constructor() {
    afterNextRender(() => {
      if (window.matchMedia(AUTOFOCUS_QUERY).matches)
        this.pageFocus.moveTo(this.titleField().nativeElement, { preventScroll: true });
    });
  }
}
