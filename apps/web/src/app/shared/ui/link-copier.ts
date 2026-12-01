import { Service, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Toaster } from './toast';

/**
 * Copies what the user pastes elsewhere (a vote's own link, the connector's address, a link or a
 * message to share) and says so in a toast, "Enlace copiado" unless told what to say. When the
 * browser refuses (no permission, not a secure page), nothing is copied and nothing is said.
 */
@Service()
export class LinkCopier {
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  /** Copies `text`, starting at once, and then says `said`, a key of the catalogue. */
  async copy(text: string, said = 'common.toast.linkCopied'): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    this.toaster.show(this.transloco.translate(said));
  }
}
