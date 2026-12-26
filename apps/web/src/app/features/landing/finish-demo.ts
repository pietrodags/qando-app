import {
  Component,
  Injectable,
  ViewEncapsulation,
  forwardRef,
  inject,
  signal,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { suggestedDeadline } from '@qando/domain';
import { LinkCopier } from '../../shared/ui/link-copier';
import { Toast, Toaster } from '../../shared/ui/toast';
import { CreateDone } from '../create/create-done';
import { today } from '../create/today';
import type { CreatedEvent } from '../create/wizard-finish';
import { type Actor, Demo, type Slide } from './demo-card';
import { BLANK, type Field, type FilledIn, FinishForm } from './finish-form';
import type { Spot } from './hand';
import { Take } from './take';

// Off the middle, for what they press to show.
const ON_TOGGLE: Spot = { x: 0.85, y: 0.6 };
const ON_FIELD: Spot = { x: 0.3, y: 0.55 };
const ON_BUTTON: Spot = { x: 0.8, y: 0.8 };

const PARTICIPATION_ID = 'p8teKphELPWfTjBJN699Lw';

/** Says that it has copied, and leaves the visitor's clipboard as it was. */
@Injectable()
class ShownCopier implements Pick<LinkCopier, 'copy'> {
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  copy(): Promise<void> {
    this.toaster.show(this.transloco.translate('common.toast.linkCopied'));
    return Promise.resolve();
  }
}

@Component({
  selector: 'app-finish-demo',
  imports: [CreateDone, FinishForm, Take, Toast],
  // Its styles move the toast, and draw what the hand is over as under a mouse.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'finish-demo' },
  styleUrl: './finish-demo.scss',
  template: `
    @if (ownCard()) {
      <app-create-done [event]="event" />
      <app-toast />
    } @else {
      <app-finish-form
        *appTake="take()"
        [class.after-done]="afterDone()"
        [filledIn]="filledIn()"
        [deadline]="event.deadline"
      />
      <app-create-done class="card-to-come" [event]="event" />
    }
  `,
  providers: [
    { provide: Demo, useExisting: forwardRef(() => FinishDemo) },
    Toaster,
    { provide: LinkCopier, useClass: ShownCopier },
  ],
})
export class FinishDemo extends Demo {
  private readonly words =
    inject(TranslocoService).translateObject<Record<Field, string>>('landing.tour.finish');
  override readonly ownCard = signal<boolean>(false);
  protected readonly afterDone = signal<boolean>(false);
  protected readonly take = signal<number>(0);
  protected readonly filledIn = signal<FilledIn>(BLANK);
  protected readonly event: CreatedEvent = {
    participationId: PARTICIPATION_ID,
    deadline: suggestedDeadline([], today()),
    title: '',
    votingOpen: true,
  };

  override reset(): void {
    this.afterDone.set(this.ownCard());
    this.ownCard.set(false);
    this.filledIn.set(BLANK);
    this.take.update((take) => take + 1);
  }

  override readonly slides = this.slidesOf(this.words);

  override firstPhrase(): string {
    return 'note';
  }

  override async play(actor: Actor): Promise<void> {
    await actor.click(this.part('.note-toggle'), ON_TOGGLE);
    this.fillIn({ noteOpen: true });
    await actor.wait(100);
    await this.write(actor, 'note', 55);
    await actor.say('who');
    await this.write(actor, 'email', 45);

    await actor.click(this.part('.nav-button'), ON_BUTTON);
    this.fillIn({ writing: null, sending: true });
    await actor.wait(300);
    await actor.say('asks');
    actor.fadeTo(() => {
      this.ownCard.set(true);
    }, 300);
    await actor.wait(900);
    await actor.click(this.part('.channel:last-child'), ON_BUTTON);
    await actor.wait(1200);
  }

  private async write(actor: Actor, field: Field, msPerLetter: number): Promise<void> {
    await actor.click(this.part(`[data-field='${field}']`), ON_FIELD, 420);
    this.fillIn({ writing: field });
    await actor.type(
      this.words[field],
      (soFar) => {
        this.fillIn({ [field]: soFar });
      },
      msPerLetter,
    );
    await actor.wait(200);
  }

  private slidesOf({ note, email }: Readonly<Record<Field, string>>): readonly Slide[] {
    const form = (phrase: string, filledIn: FilledIn): Slide => ({
      phrase,
      show: () => {
        this.reset();
        this.filledIn.set(filledIn);
      },
    });
    const noted = { ...BLANK, noteOpen: true, note };
    return [
      form('note', noted),
      form('who', { ...noted, email }),
      {
        phrase: 'asks',
        show: () => {
          this.ownCard.set(true);
        },
      },
    ];
  }

  private fillIn(change: Partial<FilledIn>): void {
    this.filledIn.update((filledIn) => ({ ...filledIn, ...change }));
  }
}
