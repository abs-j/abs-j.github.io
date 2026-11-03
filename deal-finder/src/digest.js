const money = (n, c = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency: c }).format(n);

export function renderDigest(results, date = new Date()) {
  const out = [`# Deal digest ${date.toISOString().slice(0, 10)}`, ''];
  for (const r of results) {
    out.push(`## ${r.item}`);
    const s = r.stats;
    out.push(s.typical
      ? `_Typical price ${money(s.typical)} (median of ${s.n} listings over 90 days, ${s.confidence} confidence). Scanned ${r.scanned}._`
      : `_No price baseline yet. Scanned ${r.scanned}._`);
    if (!r.ranked.length) out.push('', 'No deals below the typical price today.');
    r.ranked.forEach((x, i) => {
      const l = x.listing;
      const flags = x.flags.length ? ` (${x.flags.join(', ')})` : '';
      out.push('', `${i + 1}. **${l.title}** (${l.source}) ${money(l.price, l.currency)}, ${(x.pctBelow * 100).toFixed(0)}% below ${money(x.typical)}${l.location ? `, ${l.location}` : ''}${flags}`, `   ${l.url}`);
    });
    for (const p of r.problems) out.push('', `⚠ ${p}`);
    out.push('');
  }
  return out.join('\n');
}
