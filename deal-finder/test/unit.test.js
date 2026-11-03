import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { parsePrice, validatePayload, finalize } from '../src/schema.js';
import { runLadder } from '../src/ladder.js';
import { scoreListings } from '../src/scoring.js';
import { History } from '../src/history.js';
import { ariaToCards } from '../src/reader.js';
import { ITEM_RE, fromJsonBlobs, parseJsonBlobs } from '../src/sources/marketplace.js';
import { renderDigest } from '../src/digest.js';

const mk = (id, price, extra = {}) => finalize({ nativeId: id, title: `Scale ${id}`, price, url: `http://x/${id}`, ...extra }, 'marketplace', 'dom');

test('parsePrice', () => {
  assert.equal(parsePrice('$1,299.50').amount, 1299.5);
  assert.equal(parsePrice('Free').amount, 0);
  assert.equal(parsePrice('£8').currency, 'GBP');
  assert.equal(parsePrice('call me'), null);
});

test('validator rejects garbage and dedupes', () => {
  const v = validatePayload([mk('1', 10), mk('1', 10), { title: 'x' }, mk('2', NaN)]);
  assert.equal(v.valid.length, 1);
  assert.equal(v.ok, false); // 1 of 4 valid is below the 70% bar
});

test('ladder falls through a rung that fails validation', async () => {
  const r = await runLadder([
    { name: 'network', run: async () => [{ nonsense: true }] },
    { name: 'dom', run: async () => { throw new Error('selector gone'); } },
    { name: 'aria', run: async () => [mk('7', 9)] },
  ]);
  assert.equal(r.rung, 'aria');
  assert.equal(r.attempts.length, 3);
  assert.equal(r.attempts[1].error, 'selector gone');
});

test('ladder stops on fatal errors', async () => {
  await assert.rejects(runLadder([{ name: 'a', run: async () => { throw Object.assign(new Error('login'), { fatal: true }); } }]), /login/);
});

test('graphql parser finds nodes anywhere, handles NDJSON and for(;;) prefix', () => {
  const blob = { deep: { a: [{ b: { marketplace_listing_title: 'Scale', id: '9', listing_price: { amount: '5.00', currency: 'USD' } } }] } };
  const parsed = parseJsonBlobs(`for (;;);${JSON.stringify(blob)}\n${JSON.stringify(blob)}`);
  const out = fromJsonBlobs(parsed, 'https://fb.test');
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'marketplace:9');
  assert.equal(out[0].url, 'https://fb.test/marketplace/item/9/');
});

test('aria snapshot parser', () => {
  const snap = `- main:
  - link "$25 Digital Bathroom Scale Austin, TX":
    - /url: /marketplace/item/111/?ref=search
    - img "x"
  - link "Home":
    - /url: /`;
  const cards = ariaToCards(snap, ITEM_RE);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].href, '/marketplace/item/111/?ref=search');
});

test('scoring ignores was-price, flags too-good prices, applies filters', () => {
  const ls = [mk('a', 20), mk('b', 20, { condition: 'fair' }), mk('c', 5), mk('d', 80), { ...mk('e', 20), title: 'Broken scale for parts' }, { ...mk('f', 20), listedWasPrice: 999 }];
  const r = scoreListings(ls, { typical: 40, maxPrice: 50, exclude: ['broken'] });
  const ids = r.map((x) => x.listing.id.split(':')[1]);
  assert.ok(!ids.includes('d') && !ids.includes('e'));
  assert.ok(ids.indexOf('a') < ids.indexOf('b'));
  assert.equal(r.find((x) => x.listing.id.endsWith('c')).flags.includes('too_good_check_for_scam'), true);
  assert.equal(r.find((x) => x.listing.id.endsWith('f')).pctBelow, 0.5); // was-price 999 had no effect
});

test('history: median of distinct listings, one observation per day, old data pruned', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'df-'));
  const h = new History(path.join(dir, 'h.json'));
  const day = 864e5;
  const t0 = Date.parse('2026-01-01');
  await h.record('scale', [mk('1', 10), mk('2', 20), mk('3', 30)], t0);
  await h.record('scale', [mk('1', 12)], t0 + 1000); // same day: replaced, not appended
  await h.record('scale', [mk('4', 1000)], t0 - 200 * day); // 200 days before t0
  await h.record('scale', [mk('5', 20)], t0 + 2000);
  const s = await h.stats('scale', { now: t0 + day });
  assert.equal(s.n, 4);
  assert.equal(s.typical, 20); // median of 12, 20, 30, 20
  const reloaded = await new History(path.join(dir, 'h.json')).stats('scale', { now: t0 + day });
  assert.equal(reloaded.n, 4); // persisted to disk
});

test('digest renders ranked lines and warnings', () => {
  const md = renderDigest([{ item: 'weight scale', scanned: 3, problems: ['amazon: boom'], stats: { typical: 40, n: 12, confidence: 'medium' },
    ranked: [{ listing: mk('a', 20), typical: 40, pctBelow: 0.5, flags: [] }] }]);
  assert.match(md, /50% below \$40\.00/);
  assert.match(md, /⚠ amazon: boom/);
});
