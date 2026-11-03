import { finalize, parsePrice, validatePayload } from './schema.js';
import { runLadder, fatal } from './ladder.js';
import { pace, humanScroll } from './browser.js';
import { parseJsonBlobs } from './sources/marketplace.js';
import { callModel, extractCode, extractJson, hasModel } from './llm.js';
import { createHash } from 'node:crypto';

/** Parse Playwright's ariaSnapshot() text into raw cards for items whose link matches hrefRe. */
export function ariaToCards(snapshot, hrefRe) {
  const cards = [];
  let cur = null;
  for (const line of snapshot.split('\n')) {
    const indent = line.match(/^(\s*)/)[1].length;
    const link = /^\s*- link "(.*?)"(?::|\s|$)/.exec(line);
    if (link) {
      cur = { indent, lines: [link[1]], href: null };
      cards.push(cur);
      continue;
    }
    if (!cur) continue;
    if (indent <= cur.indent) { cur = null; continue; }
    const url = /\/url:\s*(\S+)/.exec(line);
    if (url) cur.href = url[1];
    const text = /^\s*- text:\s*(.+)$/.exec(line);
    if (text) cur.lines.push(text[1].replace(/^"|"$/g, ''));
  }
  return cards.filter((c) => c.href && hrefRe.test(c.href)).map(({ href, lines }) => ({ href, lines }));
}

const stableId = (...parts) => createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12);

async function visionCards(page) {
  const png = await page.screenshot({ type: 'png' });
  const text = await callModel({
    system: 'You read marketplace search-result screenshots. Reply with JSON only.',
    content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } },
      { type: 'text', text: 'List every listing card visible. JSON array of {"title","priceText","locationText"}.' },
    ],
  });
  return extractJson(text);
}

/** Ask a model to rewrite the in-page extractor against a trimmed DOM sample. */
async function repairRecipe(page, spec) {
  const html = await page.evaluate(() => {
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('script,style,svg,noscript').forEach((n) => n.remove());
    return clone.innerHTML.replace(/\s+/g, ' ').slice(0, 40000);
  });
  const text = await callModel({
    system: 'You write a single JavaScript arrow function that runs in a browser page. Reply with code only.',
    content: `The previous extractor stopped working. Write \`() => [...]\` returning an array of raw listing cards:
{href, asin?, title?, priceText?, wasPriceText?, locationText?, lines?: string[], img?}.
Site: ${spec.name}. Item links match ${spec.hrefRe}. Previous extractor:\n${spec.domRecipe}\n\nDOM sample:\n${html}`,
  });
  return extractCode(text);
}

/**
 * Read one search page through the ladder: network -> dom -> aria -> vision.
 * Returns {listings, rung, attempts, repaired?}.
 */
export async function readSearch({ context, spec, query, opts = {}, config, recipes, log = () => {} }) {
  const base = config.bases[spec.name];
  const page = await context.newPage();
  const captured = [];
  if (spec.captureUrlRe) {
    page.on('response', async (r) => {
      if (!spec.captureUrlRe.test(r.url())) return;
      try { captured.push(...parseJsonBlobs(await r.text())); } catch { /* body unavailable */ }
    });
  }
  try {
    await pace(config);
    const url = spec.searchUrl(base, query, opts);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (spec.loginRequired(page)) throw fatal(`${spec.name}: login required. Run "npm run login" once.`, 'LOGIN_REQUIRED');
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await humanScroll(page, config);
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    const evalRecipe = (code) => page.evaluate(`(${code})()`);
    const toListings = (cards, rung) =>
      cards.map((c) => spec.cardToCandidate(c, base)).filter(Boolean).map((c) => finalize(c, spec.name, rung));
    const cached = await recipes.get(spec.name);

    const rungs = [];
    if (spec.fromJsonBlobs) {
      rungs.push({
        name: 'network',
        run: async () => {
          const embedded = await page.$$eval('script[type="application/json"]', (els) => els.map((e) => e.textContent));
          return spec.fromJsonBlobs([...captured, ...embedded.flatMap((t) => parseJsonBlobs(t))], base);
        },
      });
    }
    rungs.push({
      name: 'dom',
      run: async () => {
        if (cached?.code) {
          const viaCache = toListings(await evalRecipe(cached.code).catch(() => []), 'dom-repaired');
          if (viaCache.length) return viaCache;
        }
        return toListings(await evalRecipe(spec.domRecipe), 'dom');
      },
    });
    rungs.push({
      name: 'aria',
      run: async () => toListings(ariaToCards(await page.locator('body').ariaSnapshot(), spec.hrefRe), 'aria'),
    });
    if (hasModel()) {
      rungs.push({
        name: 'vision',
        run: async () => {
          // Screenshots carry no hrefs: ids are content hashes and url is the search page.
          return (await visionCards(page)).map((c) => {
            const p = parsePrice(c.priceText);
            return finalize({
              nativeId: stableId(spec.name, c.title, c.priceText),
              title: c.title,
              price: p ? p.amount : NaN,
              currency: p?.currency,
              location: c.locationText,
              url: page.url(),
              pointer: 'screenshot',
            }, spec.name, 'vision');
          });
        },
      });
    }

    const result = await runLadder(rungs, { log });
    const domBroken = result.attempts.some((a) => a.rung === 'dom' && !(a.valid > 0));
    if (domBroken && !result.failed && result.rung !== 'dom' && hasModel()) {
      result.repaired = await tryRepair({ page, spec, recipes, toListings, evalRecipe, log });
    }
    return result;
  } finally {
    await page.close();
  }
}

async function tryRepair({ page, spec, recipes, toListings, evalRecipe, log }) {
  const prior = await recipes.get(spec.name);
  if (prior?.repairAttemptedAt && Date.now() - Date.parse(prior.repairAttemptedAt) < 864e5) return false;
  await recipes.put(spec.name, { repairAttemptedAt: new Date().toISOString() });
  try {
    const code = await repairRecipe(page, spec);
    const v = validatePayload(toListings(await evalRecipe(code), 'dom-repaired'));
    if (!v.ok) return false;
    await recipes.put(spec.name, { code, source: 'model' });
    log(`cached repaired ${spec.name} extractor (${v.valid.length} listings)`);
    return true;
  } catch (e) {
    log(`repair failed: ${e.message}`);
    return false;
  }
}
