import { Component, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { SignedInAccount } from '@qando/contracts';
import { Toaster } from '../../shared/ui/toast';
import { HoverTip } from '../../shared/ui/hover-tip';
import { Tooltip } from '../../shared/ui/tooltip';
import { Session } from '../auth/session';
import { AccountDeletion } from './account-deletion';

@Component({
  selector: 'app-account-menu',
  imports: [AccountDeletion, HoverTip, RouterLink, Tooltip, TranslocoPipe],
  styleUrl: './account-menu.scss',
  templateUrl: './account-menu.html',
  host: {
    '(keydown.escape)': 'closeFromInside()',
    '(document:click)': 'closeFromOutside($event)',
    '(document:focusin)': 'closeFromOutside($event)',
  },
})
export class AccountMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  readonly account = input.required<SignedInAccount>();

  private readonly toggle = viewChild.required<ElementRef<HTMLButtonElement>>('toggle');
  protected readonly open = signal(false);
  protected readonly deleting = signal(false);
  protected readonly who = computed<string>(
    () => this.account().name.trim() || this.account().email,
  );
  /** By code point: `who()[0]` would cut an emoji in half. */
  protected readonly initial = computed<string>(() =>
    (Array.from(this.who())[0] ?? '').toLocaleUpperCase(),
  );

  /**
   * The focus goes to the button, where most browsers put it on a press but Safari does not: an
   * open menu holds the focus, so Escape reaches it, and a page moves the focus to what arrives
   * only while nobody has it (`PageFocus`).
   */
  protected toggleMenu(): void {
    this.toggle().nativeElement.focus();
    this.open.update((open) => !open);
  }

  protected closeFromInside(): void {
    if (!this.open()) return;
    this.toggle().nativeElement.focus();
    this.open.set(false);
  }

  protected closeFromOutside({ target }: Event): void {
    if (target instanceof Node && this.host.nativeElement.contains(target)) return;
    this.open.set(false);
  }

  /**
   * The focus goes back to the menu's button first: the browser puts it there again once the
   * question is closed.
   */
  protected askDeletion(): void {
    this.closeFromInside();
    this.deleting.set(true);
  }

  protected async signOut(): Promise<void> {
    this.closeFromInside();
    try {
      await this.session.signOut();
    } catch {
      this.toaster.show(this.transloco.translate('shell.signOutFailed'));
      return;
    }
    await this.router.navigateByUrl('/');
    this.toaster.show(this.transloco.translate('shell.signedOut'));
  }
}
