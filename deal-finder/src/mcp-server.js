#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createApp } from './app.js';

const app = createApp();
const server = new McpServer(
  { name: 'deal-finder', version: '0.1.0' },
  {
    instructions:
      'Prefer search_marketplace, search_amazon, get_listing_details and check_price_history: each returns structured data in one call. ' +
      'Only fall back to browser control if a tool fails (read the "attempts" field first). ' +
      'list_elements/act_on_element are for actions only (typing, buttons). Never send a message, make an offer or buy without the user explicitly approving that exact action; pass confirm:true only after they have.',
  },
);

const wrap = (fn) => async (args) => {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await fn(args), null, 1) }] };
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: `${e.code ?? 'ERROR'}: ${e.message}` }] };
  }
};

const searchShape = {
  query: z.string().min(1),
  maxPrice: z.number().positive().optional(),
  limit: z.number().int().positive().max(50).default(20),
};

server.registerTool('search_marketplace', {
  description: 'Search Facebook Marketplace. Returns normalized listings (id, title, price, location, url, images) plus which extraction rung worked.',
  inputSchema: { ...searchShape, locationSlug: z.string().optional().describe('Marketplace city slug, e.g. "austin"') },
}, wrap(({ query, ...opts }) => app.search('marketplace', query, opts)));

server.registerTool('search_amazon', {
  description: 'Search Amazon. Returns normalized listings. listedWasPrice is display only; judge deals with check_price_history.',
  inputSchema: searchShape,
}, wrap(({ query, ...opts }) => app.search('amazon', query, opts)));

server.registerTool('get_listing_details', {
  description: 'Full details (description, condition, photos) for one listing URL. assessPhotos uses a vision model on the photos and needs ANTHROPIC_API_KEY.',
  inputSchema: { url: z.url(), assessPhotos: z.boolean().default(false) },
}, wrap(({ url, assessPhotos }) => app.details(url, { assessPhotos })));

server.registerTool('check_price_history', {
  description: 'Typical (median) price, 25th percentile and listing count for a wish-list item from our own recorded history.',
  inputSchema: { item: z.string().min(1) },
}, wrap(({ item }) => app.priceHistory(item)));

server.registerTool('run_digest', {
  description: 'Run a wish list (searches all sources, scores against history) and return ranked results per item.',
  inputSchema: {
    items: z.array(z.object({
      name: z.string(), maxPrice: z.number().optional(), keywords: z.array(z.string()).default([]),
      exclude: z.array(z.string()).default([]), sources: z.array(z.enum(['amazon', 'marketplace'])).default(['amazon', 'marketplace']),
      locationSlug: z.string().optional(), maxDistanceKm: z.number().default(50),
    })).min(1),
  },
}, wrap(({ items }) => app.runWishlist({ items, top: 5 })));

server.registerTool('list_elements', {
  description: 'ACTOR. Optionally open a URL, then return a numbered list of visible interactive elements. Pick elements by id.',
  inputSchema: { url: z.url().optional() },
}, wrap(({ url }) => app.elements(url)));

server.registerTool('act_on_element', {
  description: 'ACTOR. Click or type into an element by id. Buying, paying, sending, messaging and offers are refused unless confirm is true, which you may only set after the user approved that exact action.',
  inputSchema: {
    id: z.number().int().positive(), action: z.enum(['click', 'type']), text: z.string().optional(),
    submit: z.boolean().default(false).describe('press Enter after typing (sends a message)'), confirm: z.boolean().default(false),
  },
}, wrap((a) => app.actOn(a)));

process.on('SIGINT', async () => { await app.close(); process.exit(0); });
await server.connect(new StdioServerTransport());
