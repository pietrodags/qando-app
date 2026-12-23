import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  chatGptPlugins,
  claudeConnectorForm,
  connectorAddress,
} from '../../core/api/connector-address';
import { Arrival } from '../../shared/ui/arrival';
import { AssistantLogo } from '../../shared/ui/assistant-logo';
import { LinkCopier } from '../../shared/ui/link-copier';

@Component({
  selector: 'app-assistants-page',
  imports: [Arrival, AssistantLogo, RouterLink, TranslocoPipe],
  templateUrl: './assistants-page.html',
  styleUrl: './assistants-page.scss',
})
export class AssistantsPage {
  private readonly copier = inject(LinkCopier);

  protected readonly address = connectorAddress();
  protected readonly claudeForm = claudeConnectorForm();
  protected readonly chatGpt = chatGptPlugins();

  protected copy(): Promise<void> {
    return this.copier.copy(this.address);
  }
}
