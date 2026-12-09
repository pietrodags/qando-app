import { Component, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { connectorAddress } from '../../core/api/connector-address';
import { LinkCopier } from '../../shared/ui/link-copier';

@Component({
  selector: 'app-connector-address',
  imports: [TranslocoPipe],
  styleUrl: './connector-address.scss',
  template: `
    <p class="help">{{ 'connectedApps.howTo' | transloco }}</p>
    <ul class="wells">
      <li class="well">
        <span class="url">{{ address }}</span>
        <span class="actions">
          <button type="button" class="action" (click)="copy()">
            {{ 'connectedApps.copy' | transloco }}
          </button>
        </span>
      </li>
    </ul>
  `,
})
export class ConnectorAddress {
  private readonly copier = inject(LinkCopier);
  protected readonly address = connectorAddress();

  protected copy(): Promise<void> {
    return this.copier.copy(this.address);
  }
}
