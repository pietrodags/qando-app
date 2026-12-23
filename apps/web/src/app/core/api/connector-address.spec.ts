import { chatGptPlugins, claudeConnectorForm, connectorAddress } from './connector-address';

describe('connectorAddress', () => {
  it("is the connector's path at the address the page was opened at", () => {
    expect(connectorAddress()).toBe(`${location.origin}/api/mcp`);
  });
});

describe('claudeConnectorForm', () => {
  it("is Claude's form to add a connector, filled in with qando's", () => {
    const form = new URL(claudeConnectorForm());

    expect(form.origin + form.pathname).toBe('https://claude.ai/customize/connectors');
    expect(Object.fromEntries(form.searchParams)).toEqual({
      modal: 'add-custom-connector',
      connectorName: 'qando',
      connectorUrl: connectorAddress(),
    });
  });
});

describe('chatGptPlugins', () => {
  it('is where ChatGPT adds a connector', () => {
    expect(chatGptPlugins()).toBe('https://chatgpt.com/plugins');
  });
});
