const CONDITION = { new: 1, like_new: 0.95, good: 0.85, fair: 0.65, unknown: 0.85 };

/**
 * Score = % below typical price, scaled by condition and (Marketplace) distance.
 * `typical` comes from history, never from the listing's own was-price.
 * Returns only listings that pass the wish-list filters, ranked best first.
 */
export function scoreListings(listings, { typical, maxPrice, exclude = [], maxDistanceKm = 50, typicalFor = () => null }) {
  const bad = exclude.map((w) => w.toLowerCase());
  const out = [];
  for (const l of listings) {
    if (maxPrice && l.price > maxPrice) continue;
    if (bad.some((w) => l.title.toLowerCase().includes(w))) continue;
    const ref = typicalFor(l) ?? typical;
    if (!ref || !(l.price > 0)) { out.push({ listing: l, typical: ref ?? null, pctBelow: null, score: -Infinity, flags: ref ? ['free_or_unpriced'] : ['no_baseline'] }); continue; }
    const pctBelow = (ref - l.price) / ref;
    const flags = [];
    let score = pctBelow * 100 * CONDITION[l.condition];
    if (l.source === 'marketplace' && l.distanceKm != null) score *= 1 - 0.3 * Math.min(l.distanceKm / maxDistanceKm, 1);
    if (pctBelow > 0.6) { flags.push('too_good_check_for_scam'); score *= 0.5; }
    if (l.condition === 'unknown' && l.source === 'marketplace') flags.push('condition_unknown');
    out.push({ listing: l, typical: ref, pctBelow, score, flags });
  }
  return out.sort((a, b) => b.score - a.score);
}
