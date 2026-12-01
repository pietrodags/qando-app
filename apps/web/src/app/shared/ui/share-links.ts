import { Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { LinkCopier } from './link-copier';

/**
 * Shares a link from a row of round icons on one line: WhatsApp, Discord and Telegram in a new tab,
 * the device's share sheet in the middle (only on a device that has one), an email, and a copy of
 * the link (the toast confirms). Discord has no address that opens it with a message written, so
 * its icon copies the message, for the person to paste, as it opens Discord (the toast says so).
 * Every channel carries the same title, text and link, as given. Given no link, it shares the
 * text alone, a message with nothing to open, and its copy button copies the message. `small`
 * draws it smaller, for a block under a list's item; a row with no room for its icons shrinks as
 * a whole instead of wrapping.
 */
@Component({
  selector: 'app-share-links',
  imports: [TranslocoPipe],
  styleUrl: './share-links.scss',
  templateUrl: './share-links.html',
})
export class ShareLinks {
  /** The subject of the email and the title of the share sheet. */
  readonly title = input.required<string>();
  /** The message, already translated; the link follows it. */
  readonly text = input.required<string>();
  /** The absolute link to share; without one, the text goes alone. */
  readonly url = input<string>();
  /** Smaller icons, for a block under each item of a list. */
  readonly small = input<boolean>(false);

  private readonly copier = inject(LinkCopier);
  /** Whether the device has a share sheet: a browser without one (Firefox on a computer) has none to offer. */
  protected readonly sheet = 'share' in navigator;

  private readonly message = computed(() => {
    const url = this.url();
    return url === undefined ? this.text() : `${this.text()}\n\n${url}`;
  });
  protected readonly whatsapp = computed<string>(
    () => `https://wa.me/?text=${encodeURIComponent(this.message())}`,
  );
  protected readonly telegram = computed<string>(() => {
    const url = this.url();
    // Telegram shares an address: with none, the text takes its place.
    return url === undefined
      ? `https://t.me/share/url?url=${encodeURIComponent(this.text())}`
      : `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(this.text())}`;
  });
  /** What the copy button copies, the link or else the message: its name, in the catalogue. */
  protected readonly copyName = computed<string>(() =>
    this.url() === undefined ? 'common.share.copyText' : 'common.share.copyLink',
  );
  protected readonly email = computed<string>(
    () =>
      `mailto:?subject=${encodeURIComponent(this.title())}&body=${encodeURIComponent(this.message())}`,
  );

  protected async share(): Promise<void> {
    const url = this.url();
    const data: ShareData =
      url === undefined
        ? { title: this.title(), text: this.text() }
        : { title: this.title(), text: this.text(), url };
    try {
      await navigator.share(data);
    } catch {
      // Closed by the user, or refused by the device: the rest of the row is still there.
    }
  }

  /**
   * Copies the message and opens Discord in a new tab, from the same press: the person pastes it
   * there. A button and not a link, so that no way of opening it (a middle click, "open in a new
   * tab") opens Discord without the copy. The copy starts first, while the page has the focus.
   */
  protected copyForDiscord(): Promise<void> {
    const copied = this.copier.copy(this.message(), 'common.toast.discordCopied');
    window.open('https://discord.com/app', '_blank', 'noopener');
    return copied;
  }

  protected copy(): Promise<void> {
    const url = this.url();
    return url === undefined
      ? this.copier.copy(this.text(), 'common.toast.textCopied')
      : this.copier.copy(url);
  }
}
