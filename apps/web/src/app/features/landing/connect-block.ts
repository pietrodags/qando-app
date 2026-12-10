import { NgOptimizedImage } from '@angular/common';
import { Component, DestroyRef, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { connectorAddress } from '../../core/api/connector-address';
import { AssistantLogo } from '../../shared/ui/assistant-logo';
import { copyText } from '../../shared/ui/link-copier';
import { BrandText } from './brand-text';
import { Enters } from './entrance';
import { Letters } from './letters';

const COPIED_MS = 1800;

/**
 * Its section, `#ia`, is where the header leads. Claude's form opens filled in; no link fills in
 * ChatGPT's, so its button copies the connector's address and says what to do with it.
 */
@Component({
  selector: 'app-connect-block',
  imports: [AssistantLogo, BrandText, Enters, Letters, NgOptimizedImage, TranslocoPipe],
  styleUrl: './connect-block.scss',
  templateUrl: './connect-block.html',
  host: {
    '(document:click)': 'pressed($event)',
    '(document:focusin)': 'focused($event)',
    '(document:keydown.escape)': 'escaped()',
  },
})
export class ConnectBlock {
  private readonly destroyRef = inject(DestroyRef);
  private readonly ask = viewChild.required<ElementRef<HTMLElement>>('ask');
  private readonly help = viewChild<ElementRef<HTMLElement>>('help');

  protected readonly address = connectorAddress();
  protected readonly claudeForm = `https://claude.ai/customize/connectors?${new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: 'qando',
    connectorUrl: this.address,
  }).toString()}`;

  protected readonly helping = signal(false);
  protected readonly copied = signal(false);
  protected readonly refused = signal(false);
  private wait: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.wait);
    });
  }

  protected async toggleHelp(): Promise<void> {
    this.helping.update((helping) => !helping);
    if (this.helping()) await this.copy();
  }

  protected async copy(): Promise<void> {
    const copied = await copyText(this.address);
    if (this.destroyRef.destroyed) return;
    this.refused.set(!copied);
    this.copied.set(copied);
    clearTimeout(this.wait);
    this.wait = setTimeout(() => {
      this.copied.set(false);
    }, COPIED_MS);
  }

  protected pressed({ target }: Event): void {
    if (this.isElsewhere(target)) this.helping.set(false);
  }

  /** The focus on what holds the help is not elsewhere: a press on its words leaves it there. */
  protected focused({ target }: Event): void {
    const holds = target instanceof Node && target.contains(this.ask().nativeElement);
    if (!holds && this.isElsewhere(target)) this.helping.set(false);
  }

  protected escaped(): void {
    if (!this.helping()) return;
    this.helping.set(false);
    this.ask().nativeElement.focus();
  }

  private isElsewhere(target: EventTarget | null): boolean {
    return ![this.ask(), this.help()].some(
      (part) => target instanceof Node && part?.nativeElement.contains(target),
    );
  }
}
