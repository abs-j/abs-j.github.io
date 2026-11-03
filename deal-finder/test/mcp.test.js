import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startFixture } from './fixture-server.js';

test('MCP server exposes tools and returns structured listings in one call', async () => {
  const fx = await startFixture('graphql');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'df-mcp-'));
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve('src/mcp-server.js')],
    env: {
      ...process.env, DEAL_FINDER_HOME: dir, DEAL_FINDER_MARKETPLACE_BASE: fx.base, DEAL_FINDER_AMAZON_BASE: fx.base,
      DEAL_FINDER_MIN_DELAY_MS: '0', DEAL_FINDER_MAX_DELAY_MS: '1', DEAL_FINDER_SCROLL_STEPS: '1',
    },
  }));
  try {
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ['search_marketplace', 'search_amazon', 'get_listing_details', 'check_price_history', 'list_elements', 'act_on_element']) assert.ok(names.includes(n), n);

    const res = await client.callTool({ name: 'search_marketplace', arguments: { query: 'weight scale', limit: 2 } });
    const body = JSON.parse(res.content[0].text);
    assert.equal(body.rung, 'network');
    assert.equal(body.count, 2);

    // Actor safety: a "Send"-style button is refused without confirm.
    const html = 'data:text/html,<button>Send message</button><button>Next</button>';
    const els = JSON.parse((await client.callTool({ name: 'list_elements', arguments: { url: html } })).content[0].text);
    const send = els.find((e) => /send/i.test(e.name));
    const refused = JSON.parse((await client.callTool({ name: 'act_on_element', arguments: { id: send.id, action: 'click' } })).content[0].text);
    assert.equal(refused.needsConfirmation, true);
    const ok = JSON.parse((await client.callTool({ name: 'act_on_element', arguments: { id: els.find((e) => e.name === 'Next').id, action: 'click' } })).content[0].text);
    assert.equal(ok.ok, true);
  } finally { await client.close(); await fx.close(); }
});
