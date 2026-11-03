import fs from 'node:fs/promises';
import { loadConfig } from './config.js';
import { openContext, resetPageBudget } from './browser.js';
import { readSearch } from './reader.js';
import { Recipes } from './recipes.js';
import { History } from './history.js';
import { scoreListings } from './scoring.js';
import { keepaTypical } from './keepa.js';
import { getListingDetails } from './details.js';
import { listElements, act } from './actor.js';
import * as marketplace from './sources/marketplace.js';
import * as amazon from './sources/amazon.js';

const SPECS = { marketplace: marketplace.spec, amazon: amazon.spec };

export function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  const history = new History(config.historyFile);
  const recipes = new Recipes(config.recipesFile);
  const log = (m) => process.stderr.write(`[deal-finder] ${m}\n`);
  let ctxPromise = null;
  let actorPage = null;
  const context = () => (ctxPromise ??= openContext(config));

  async function search(source, query, opts = {}) {
    const result = await readSearch({ context: await context(), spec: SPECS[source], query, opts, config, recipes, log });
    const listings = opts.limit ? result.listings.slice(0, opts.limit) : result.listings;
    return { source, query, rung: result.rung, failed: Boolean(result.failed), repaired: result.repaired, attempts: result.attempts, count: listings.length, listings };
  }

  /** One wish-list item: search every source and keyword, record history, score. */
  async function huntItem(item, { top = 5 } = {}) {
    const queries = item.keywords.length ? item.keywords : [item.name];
    const all = new Map();
    const problems = [];
    for (const source of item.sources) {
      for (const q of queries) {
        try {
          const r = await search(source, q, { maxPrice: item.maxPrice, locationSlug: item.locationSlug });
          if (r.failed) problems.push(`${source} "${q}": every rung failed (${r.attempts.map((a) => `${a.rung}:${a.error ?? a.valid + '/' + a.total}`).join(', ')})`);
          for (const l of r.listings) all.set(l.id, l);
        } catch (e) {
          problems.push(`${source} "${q}": ${e.message}`);
          if (e.code === 'LOGIN_REQUIRED') break;
        }
      }
    }
    const listings = [...all.values()];
    await history.record(item.name, listings);
    const stats = await history.stats(item.name);

    // Prefer Amazon price-tracker data when available (top few ASINs only: tokens cost money).
    const keepa = new Map();
    if (config.keepaKey) {
      for (const l of listings.filter((x) => x.source === 'amazon').sort((a, b) => a.price - b.price).slice(0, 10)) {
        const t = await keepaTypical(l.id.split(':')[1], config.keepaKey);
        if (t) keepa.set(l.id, t);
      }
    }
    const ranked = scoreListings(listings, {
      typical: stats.typical, maxPrice: item.maxPrice, exclude: item.exclude, maxDistanceKm: item.maxDistanceKm,
      typicalFor: (l) => keepa.get(l.id) ?? null,
    }).filter((r) => r.pctBelow != null && r.pctBelow > 0).slice(0, top);
    return { item: item.name, stats, scanned: listings.length, ranked, problems };
  }

  async function runWishlist(wishlist) {
    resetPageBudget();
    const results = [];
    for (const item of wishlist.items) results.push(await huntItem(item, { top: wishlist.top }));
    return results;
  }

  async function priceHistory(item) { return history.stats(item); }
  async function details(url, opts = {}) { return getListingDetails({ context: await context(), url, config, ...opts }); }

  // Actor: one persistent page the model drives by element ID.
  async function openActorPage(url) {
    const ctx = await context();
    actorPage ??= await ctx.newPage();
    if (url) await actorPage.goto(url, { waitUntil: 'domcontentloaded' });
    return actorPage;
  }
  async function elements(url) { return listElements(await openActorPage(url)); }
  async function actOn(args) {
    await fs.mkdir(config.dataDir, { recursive: true });
    return act(await openActorPage(), args, { logFile: config.actionLog });
  }

  async function close() { if (ctxPromise) await (await ctxPromise).close(); ctxPromise = null; actorPage = null; }
  return { config, search, huntItem, runWishlist, priceHistory, details, elements, actOn, close, context };
}
