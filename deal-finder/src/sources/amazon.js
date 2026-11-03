import { parsePrice } from '../schema.js';

export const ITEM_RE = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/;

/** Raw card contract: {href?, asin?, title?, priceText?, wasPriceText?, lines?, img?} */
export function cardToCandidate(card, base) {
  const asin = card.asin || ITEM_RE.exec(card.href ?? '')?.[1];
  if (!asin) return null;
  const lines = (card.lines ?? []).map((s) => s.trim()).filter(Boolean);
  let priceText = card.priceText ?? lines.find((l) => parsePrice(l));
  let title = card.title;
  if (lines.length === 1 && !card.priceText) {
    const p = parsePrice(lines[0]);
    if (p) { priceText = p.match; title ??= lines[0].replace(p.match, '').trim(); }
  }
  title ??= lines.find((l) => l !== priceText);
  const p = parsePrice(priceText);
  const was = parsePrice(card.wasPriceText);
  return {
    nativeId: asin,
    title,
    price: p ? p.amount : NaN,
    currency: p?.currency,
    url: `${base.replace(/\/$/, '')}/dp/${asin}`,
    imageUrls: card.img ? [card.img] : [],
    listedWasPrice: was?.amount || undefined,
    pointer: `[data-asin="${asin}"]`,
  };
}

export const DOM_RECIPE = `() => {
  const out = [];
  for (const el of document.querySelectorAll('[data-component-type="s-search-result"][data-asin]')) {
    const asin = el.getAttribute('data-asin');
    if (!asin) continue;
    const price = el.querySelector('.a-price:not(.a-text-price) .a-offscreen');
    const was = el.querySelector('.a-price.a-text-price .a-offscreen');
    out.push({
      asin,
      title: (el.querySelector('h2')?.innerText || '').trim(),
      priceText: price?.textContent?.trim(),
      wasPriceText: was?.textContent?.trim(),
      img: el.querySelector('img.s-image')?.src,
    });
  }
  return out;
}`;

export const spec = {
  name: 'amazon',
  hrefRe: ITEM_RE,
  captureUrlRe: null, // server-rendered HTML: no useful JSON feed, ladder starts at DOM
  domRecipe: DOM_RECIPE,
  cardToCandidate,
  fromJsonBlobs: null,
  searchUrl(base, query, { maxPrice } = {}) {
    const u = new URL(`${base.replace(/\/$/, '')}/s`);
    u.searchParams.set('k', query);
    if (maxPrice) u.searchParams.set('rh', `p_36:-${Math.round(maxPrice * 100)}`);
    return u.toString();
  },
  loginRequired: () => false, // search works logged out; captcha surfaces as failed rungs
};
