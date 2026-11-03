import { z } from 'zod';

export const RUNGS = ['network', 'dom', 'dom-repaired', 'aria', 'vision'];

/** The one shape every source converts into. */
export const Listing = z.object({
  id: z.string().min(3), // "<source>:<native id>", stable across runs
  source: z.enum(['amazon', 'marketplace']),
  title: z.string().min(2),
  price: z.number().finite().nonnegative(),
  currency: z.string().length(3),
  location: z.string().optional(),
  seller: z.string().optional(),
  postedAt: z.iso.datetime().optional(),
  url: z.url(),
  imageUrls: z.array(z.url()).default([]),
  condition: z.enum(['new', 'like_new', 'good', 'fair', 'unknown']).default('unknown'),
  distanceKm: z.number().nonnegative().optional(),
  // Display only. Never used for scoring (sellers fake was-prices).
  listedWasPrice: z.number().positive().optional(),
  // Where this was parsed from, so the actor can find it again.
  origin: z.object({ rung: z.enum(RUNGS), pointer: z.string().min(1) }),
});

const SYMBOLS = { 'US$': 'USD', 'CA$': 'CAD', 'C$': 'CAD', 'A$': 'AUD', $: 'USD', '£': 'GBP', '€': 'EUR' };
const PRICE_RE = /(US\$|CA\$|C\$|A\$|\$|£|€)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/;

export function parsePrice(text) {
  if (!text) return null;
  if (/^\s*free\s*$/i.test(text)) return { amount: 0, currency: 'USD', match: text };
  const m = PRICE_RE.exec(text);
  if (!m) return null;
  return { amount: Number(m[2].replaceAll(',', '')), currency: SYMBOLS[m[1]] ?? 'USD', match: m[0] };
}

export function mapCondition(text = '') {
  const t = text.toLowerCase();
  if (/like new|open box/.test(t)) return 'like_new';
  if (/\bnew\b/.test(t) && !/used/.test(t)) return 'new';
  if (/good/.test(t)) return 'good';
  if (/fair|acceptable|poor|for parts/.test(t)) return 'fair';
  return 'unknown';
}

/**
 * Validate a batch. A site change must fail loudly: the batch is only "ok"
 * when most candidates validate, otherwise the ladder moves to the next rung.
 */
export function validatePayload(items, { minRatio = 0.7 } = {}) {
  const valid = [];
  const errors = [];
  const seen = new Set();
  for (const item of items) {
    const r = Listing.safeParse(item);
    if (!r.success) {
      errors.push(r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '));
    } else if (!seen.has(r.data.id)) {
      seen.add(r.data.id);
      valid.push(r.data);
    }
  }
  const total = items.length;
  return { ok: valid.length > 0 && valid.length / total >= minRatio, total, valid, errors };
}

/** Turn a rung-specific candidate into the canonical (unvalidated) shape. */
export function finalize(c, source, rung) {
  return {
    id: `${source}:${c.nativeId}`,
    source,
    title: c.title,
    price: c.price,
    currency: c.currency ?? 'USD',
    location: c.location || undefined,
    seller: c.seller || undefined,
    postedAt: c.postedAt || undefined,
    url: c.url,
    imageUrls: c.imageUrls ?? [],
    condition: c.condition ?? (source === 'amazon' ? 'new' : 'unknown'),
    distanceKm: c.distanceKm,
    listedWasPrice: c.listedWasPrice,
    origin: { rung, pointer: c.pointer ?? rung },
  };
}
