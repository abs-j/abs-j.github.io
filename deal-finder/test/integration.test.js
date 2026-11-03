import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { startFixture } from './fixture-server.js';

const fast = (base) => ({ bases: { marketplace: base, amazon: base }, pace: { minMs: 0, maxMs: 1, scrollSteps: 1, maxPagesPerRun: 50 } });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'df-int-'));
const appFor = (base) => {
  const dir = tmp();
  return createApp({ ...fast(base), dataDir: dir, profileDir: path.join(dir, 'p'), historyFile: path.join(dir, 'h.json'), recipesFile: path.join(dir, 'r.json') });
};

for (const [mode, expectRung] of [['graphql', 'network'], ['changed', 'dom']]) {
  test(`marketplace read via ${expectRung} rung (graphql ${mode})`, async () => {
    const fx = await startFixture(mode);
    const app = appFor(fx.base);
    try {
      const r = await app.search('marketplace', 'weight scale');
      assert.equal(r.rung, expectRung, JSON.stringify(r.attempts));
      assert.equal(r.count, 3);
      const l = r.listings.find((x) => x.id === 'marketplace:222');
      assert.equal(l.price, 12);
      assert.equal(l.title, 'Etekcity Body Weight Scale');
      assert.equal(l.url, `${fx.base}/marketplace/item/222/`);
      assert.equal(l.origin.rung, expectRung);
      if (mode === 'changed') assert.equal(r.attempts[0].rung, 'network'); // tried first, rejected by the validator
    } finally { await app.close(); await fx.close(); }
  });
}

test('amazon keeps was-price display-only; wishlist run ranks against history', async () => {
  const fx = await startFixture('graphql');
  const app = appFor(fx.base);
  try {
    const a = await app.search('amazon', 'scale');
    assert.equal(a.count, 1);
    assert.equal(a.listings[0].id, 'amazon:B0ABCDEF12');
    assert.equal(a.listings[0].price, 14.99);
    assert.equal(a.listings[0].listedWasPrice, 39.99);
    const res = await app.runWishlist({ top: 5, items: [{ name: 'weight scale', maxPrice: 40, keywords: ['scale'], exclude: [], sources: ['amazon', 'marketplace'], maxDistanceKm: 50 }] });
    assert.equal(res[0].scanned, 4);
    assert.equal(res[0].stats.typical, 19.995); // median of 12, 14.99, 25, 40
    assert.equal(res[0].ranked[0].listing.id, 'marketplace:222');
  } finally { await app.close(); await fx.close(); }
});
