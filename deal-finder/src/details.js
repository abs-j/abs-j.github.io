import { pace } from './browser.js';
import { parseJsonBlobs, findListingNodes } from './sources/marketplace.js';
import { mapCondition, parsePrice } from './schema.js';
import { callModel, extractJson, hasModel } from './llm.js';

/** Full detail for one listing URL. Network/embedded JSON first, DOM text second. */
export async function getListingDetails({ context, url, config, assessPhotos = false }) {
  const page = await context.newPage();
  const blobs = [];
  page.on('response', async (r) => {
    if (!/\/api\/graphql/.test(r.url())) return;
    try { blobs.push(...parseJsonBlobs(await r.text())); } catch { /* ignore */ }
  });
  try {
    await pace(config);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    const embedded = await page.$$eval('script[type="application/json"]', (els) => els.map((e) => e.textContent));
    blobs.push(...embedded.flatMap((t) => parseJsonBlobs(t)));

    let detail = null;
    for (const b of blobs) {
      for (const n of findListingNodes(b)) {
        if (!url.includes(String(n.id))) continue;
        const attrs = n.attribute_data ?? [];
        const cond = attrs.find((a) => /condition/i.test(a.attribute_name ?? ''))?.label ?? n.condition_text ?? '';
        detail = {
          rung: 'network',
          title: n.marketplace_listing_title,
          price: Number(n.listing_price?.amount),
          currency: n.listing_price?.currency ?? 'USD',
          description: n.redacted_description?.text ?? n.description?.text ?? '',
          condition: mapCondition(cond),
          conditionText: cond || undefined,
          seller: n.marketplace_listing_seller?.name,
          location: [n.location?.reverse_geocode?.city, n.location?.reverse_geocode?.state].filter(Boolean).join(', '),
          imageUrls: (n.listing_photos ?? []).map((p) => p.image?.uri).filter(Boolean),
        };
      }
    }
    if (!detail) {
      const dom = await page.evaluate(() => ({
        title: (document.querySelector('#productTitle, h1')?.innerText || document.title || '').trim(),
        priceText: document.querySelector('.a-price .a-offscreen')?.textContent?.trim(),
        text: (document.querySelector('#feature-bullets, [role=main], main')?.innerText || document.body.innerText).slice(0, 4000),
        images: [...document.images].map((i) => i.src).filter((s) => /^https?:/.test(s)).slice(0, 6),
      }));
      const p = parsePrice(dom.priceText) ?? parsePrice(dom.text);
      detail = {
        rung: 'dom', title: dom.title, price: p?.amount, currency: p?.currency ?? 'USD',
        description: dom.text, condition: 'unknown', imageUrls: dom.images,
      };
    }
    detail.url = url;
    if (assessPhotos && hasModel() && detail.imageUrls.length) {
      detail.photoAssessment = await assessCondition(detail.imageUrls.slice(0, 4));
    }
    return detail;
  } finally {
    await page.close();
  }
}

/** Vision is for things that exist only as images: condition in the photos. */
export async function assessCondition(imageUrls) {
  const text = await callModel({
    system: 'You judge the condition of used goods from photos. Reply with JSON only.',
    content: [
      ...imageUrls.map((u) => ({ type: 'image', source: { type: 'url', url: u } })),
      { type: 'text', text: 'JSON: {"condition":"new|like_new|good|fair|unknown","damage":[string],"notes":string}' },
    ],
    maxTokens: 500,
  });
  return extractJson(text);
}
