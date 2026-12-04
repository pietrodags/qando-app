import { Service, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Toaster } from './toast';

@Service()
export class LinkCopier {
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  /**
   * Copies `text`, starting at once, and then says `said`, a key of the catalogue. When the browser
   * refuses (no permission, not a secure page), nothing is copied and nothing is said.
   */
  async copy(text: string, said = 'common.toast.linkCopied'): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    this.toaster.show(this.transloco.translate(said));
  }
}
