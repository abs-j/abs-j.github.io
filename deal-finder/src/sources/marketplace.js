import { parsePrice, finalize, mapCondition } from '../schema.js';

export const ITEM_RE = /\/marketplace\/item\/(\d+)/;

export function parseJsonBlobs(text) {
  const t = text.replace(/^for\s*\(;;\);/, '').trim();
  try { return [JSON.parse(t)]; } catch { /* maybe newline-delimited */ }
  const out = [];
  for (const line of t.split('\n')) {
    try { out.push(JSON.parse(line)); } catch { /* skip */ }
  }
  return out;
}

/** Find listing nodes anywhere in a JSON tree, so path changes don't break us. */
export function* findListingNodes(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 40) return;
  if (!Array.isArray(obj) && typeof obj.marketplace_listing_title === 'string' && obj.id) yield obj;
  for (const v of Object.values(obj)) yield* findListingNodes(v, depth + 1);
}

const itemUrl = (base, id) => `${base.replace(/\/$/, '')}/marketplace/item/${id}/`;

export function nodeToCandidate(n, base) {
  const geo = n.location?.reverse_geocode ?? n.location?.reverse_geocode_detailed ?? {};
  const created = Number(n.creation_time);
  return {
    nativeId: String(n.id),
    title: n.marketplace_listing_title,
    price: Number(n.listing_price?.amount),
    currency: n.listing_price?.currency,
    location: [geo.city, geo.state].filter(Boolean).join(', '),
    seller: n.marketplace_listing_seller?.name,
    postedAt: created > 0 ? new Date(created * 1000).toISOString() : undefined,
    url: itemUrl(base, n.id),
    imageUrls: [n.primary_listing_photo?.image?.uri].filter(Boolean),
    condition: mapCondition(n.condition_text ?? ''),
    pointer: `graphql:node(id=${n.id})`,
  };
}

export function fromJsonBlobs(blobs, base) {
  const seen = new Map();
  for (const b of blobs) for (const n of findListingNodes(b)) seen.set(String(n.id), nodeToCandidate(n, base));
  return [...seen.values()].map((c) => finalize(c, 'marketplace', 'network'));
}

/** Raw card contract: {href, lines?, title?, priceText?, locationText?, img?} */
export function cardToCandidate(card, base) {
  const m = ITEM_RE.exec(card.href ?? '');
  if (!m) return null;
  let lines = (card.lines ?? []).map((s) => s.trim()).filter(Boolean);
  let priceText = card.priceText ?? lines.find((l) => parsePrice(l));
  let title = card.title;
  let location = card.locationText;
  if (lines.length === 1 && !card.priceText) {
    // accessibility names concatenate everything: "$25 Digital scale Austin, TX"
    const p = parsePrice(lines[0]);
    if (p) { priceText = p.match; title ??= lines[0].replace(p.match, '').trim(); lines = []; }
  }
  const rest = lines.filter((l) => l !== priceText);
  title ??= rest[0];
  location ??= rest[1];
  const p = parsePrice(priceText);
  return {
    nativeId: m[1],
    title,
    price: p ? p.amount : NaN,
    currency: p?.currency,
    location,
    url: itemUrl(base, m[1]),
    imageUrls: card.img ? [card.img] : [],
    pointer: `a[href*="/marketplace/item/${m[1]}"]`,
  };
}

export const DOM_RECIPE = `() => {
  const seen = new Set();
  const out = [];
  for (const a of document.querySelectorAll('a[href*="/marketplace/item/"]')) {
    const href = a.getAttribute('href');
    const m = href.match(/\\/marketplace\\/item\\/(\\d+)/);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ href, lines: (a.innerText || '').split('\\n'), img: a.querySelector('img')?.src });
  }
  return out;
}`;

export const spec = {
  name: 'marketplace',
  hrefRe: ITEM_RE,
  captureUrlRe: /\/api\/graphql/,
  domRecipe: DOM_RECIPE,
  cardToCandidate,
  fromJsonBlobs,
  searchUrl(base, query, { maxPrice, locationSlug } = {}) {
    const u = new URL(`${base.replace(/\/$/, '')}/marketplace/${locationSlug ? `${locationSlug}/` : ''}search`);
    u.searchParams.set('query', query);
    u.searchParams.set('sortBy', 'creation_time_descend');
    u.searchParams.set('exact', 'false');
    if (maxPrice) u.searchParams.set('maxPrice', String(maxPrice));
    return u.toString();
  },
  loginRequired: (page) => /\/login|checkpoint/.test(new URL(page.url()).pathname),
};
