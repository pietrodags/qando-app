import {
  Component,
  Injectable,
  Injector,
  ViewEncapsulation,
  afterNextRender,
  computed,
  forwardRef,
  inject,
  signal,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { type VoterIdentity, suggestedDeadline } from '@qando/domain';
import { LinkCopier } from '../../shared/ui/link-copier';
import { Toast, Toaster } from '../../shared/ui/toast';
import { CreateDone } from '../create/create-done';
import { today } from '../create/today';
import type { CreatedEvent } from '../create/wizard-finish';
import { otherDeadline } from './demo-days';
import { type Actor, Demo, type Slide } from './demo-card';
import { BLANK, type Field, type FilledIn, FinishForm } from './finish-form';
import type { Spot } from './hand';
import { Take } from './take';

// Off the middle, for what they press to show.
const ON_TOGGLE: Spot = { x: 0.85, y: 0.6 };
const ON_FIELD: Spot = { x: 0.3, y: 0.55 };
const ON_BUTTON: Spot = { x: 0.8, y: 0.8 };
const ON_DAY: Spot = { x: 0.75, y: 0.6 };
const ON_HILL: Spot = { x: 0.5, y: 0.3 };

const INFO = 'app-voter-identity-field .info';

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
      <app-create-done [event]="event()" />
      <app-toast />
    } @else {
      <app-finish-form *appTake="take()" [class.after-done]="afterDone()" [filledIn]="filledIn()" />
      <app-create-done class="card-to-come" [event]="event()" />
    }
  `,
  providers: [
    { provide: Demo, useExisting: forwardRef(() => FinishDemo) },
    Toaster,
    { provide: LinkCopier, useClass: ShownCopier },
  ],
})
export class FinishDemo extends Demo {
  private readonly injector = inject(Injector);
  private readonly words =
    inject(TranslocoService).translateObject<Record<Field, string>>('landing.tour.finish');
  override readonly ownCard = signal<boolean>(false);
  protected readonly afterDone = signal<boolean>(false);
  protected readonly take = signal<number>(0);
  private readonly blank: FilledIn = { ...BLANK, deadline: suggestedDeadline([], today()) };
  private readonly other = otherDeadline(this.blank.deadline);
  protected readonly filledIn = signal<FilledIn>(this.blank);
  protected readonly event = computed<CreatedEvent>(() => ({
    participationId: PARTICIPATION_ID,
    deadline: this.filledIn().deadline,
    title: '',
    votingOpen: true,
  }));

  override reset(): void {
    this.afterDone.set(this.ownCard());
    this.ownCard.set(false);
    this.filledIn.set(this.blank);
    this.take.update((take) => take + 1);
  }

  override readonly slides = this.slidesOf(this.words);

  override firstPhrase(): string {
    return 'deadline';
  }

  override async play(actor: Actor): Promise<void> {
    await actor.wait(500);
    await this.chooseDeadline(actor);
    await actor.say('voters');
    await this.goThroughVoters(actor);

    await actor.say('note');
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

  private async chooseDeadline(actor: Actor): Promise<void> {
    const { deadline, offered } = this.other;
    await actor.click(this.part('.day'), ON_FIELD);
    this.fillIn({ days: offered });
    await actor.wait(450);
    await actor.click(this.part(`[data-day='${Number(deadline.slice(8))}']`), ON_DAY, 550);
    this.fillIn({ deadline, days: [] });
    await actor.wait(500);
  }

  /** Each stays for as long as its sentence takes to read. */
  private async goThroughVoters(actor: Actor): Promise<void> {
    await actor.click(this.part(INFO));
    await actor.wait(900);
    await actor.click(this.part('.way:nth-of-type(1)'), ON_HILL);
    this.fillIn({ voterIdentity: 'anonymous' });
    await actor.wait(1500);
    await actor.click(this.part('.way:nth-of-type(3)'), ON_HILL, 800);
    this.fillIn({ voterIdentity: 'verified' });
    await actor.wait(2200);
    await actor.click(this.part(INFO));
    await actor.wait(200);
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
    const form = (phrase: string, filledIn: FilledIn, then = (): void => undefined): Slide => ({
      phrase,
      show: () => {
        this.reset();
        this.filledIn.set(filledIn);
        afterNextRender(then, { injector: this.injector });
      },
    });
    const dated = { ...this.blank, deadline: this.other.deadline };
    const voters = (voterIdentity: VoterIdentity): Slide =>
      form('voters', { ...dated, voterIdentity }, () => {
        this.part(INFO).click();
      });
    const noted: FilledIn = { ...dated, voterIdentity: 'verified', noteOpen: true, note };
    return [
      form('deadline', { ...dated, days: this.other.offered }),
      voters('named'),
      voters('anonymous'),
      voters('verified'),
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
