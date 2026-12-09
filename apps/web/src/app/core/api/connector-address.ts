import { connectorPath } from '@qando/contracts';

export function connectorAddress(): string {
  return `${location.origin}${connectorPath}`;
}
