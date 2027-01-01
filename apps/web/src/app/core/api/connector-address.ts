import { connectorPath } from '@qando/contracts/auth';

export function connectorAddress(): string {
  return `${location.origin}${connectorPath}`;
}

export function claudeConnectorForm(): string {
  return `https://claude.ai/customize/connectors?${new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: 'qando',
    connectorUrl: connectorAddress(),
  }).toString()}`;
}

/** No link fills in ChatGPT's form: whoever goes there pastes `connectorAddress`. */
export function chatGptPlugins(): string {
  return 'https://chatgpt.com/plugins';
}
