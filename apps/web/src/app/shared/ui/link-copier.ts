import { Service, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Toaster } from './toast';

/** Starts at once. False when the browser refuses (no permission, not a secure page). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

@Service()
export class LinkCopier {
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  /**
   * Copies `text` (`copyText`), and then says `said`, a key of the catalogue; nothing when it could
   * not.
   */
  async copy(text: string, said = 'common.toast.linkCopied'): Promise<void> {
    if (await copyText(text)) this.toaster.show(this.transloco.translate(said));
  }
}
