import { connectorAddress } from './connector-address';

describe('connectorAddress', () => {
  it("is the connector's path at the address the page was opened at", () => {
    expect(connectorAddress()).toBe(`${location.origin}/api/mcp`);
  });
});
