import fs from 'node:fs/promises';
import path from 'node:path';

const DAY = 864e5;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/** Own price history per wish-list item: item -> listingId -> [[ts, price], ...]. */
export class History {
  constructor(file) { this.file = file; this.data = null; }

  async load() {
    if (this.data) return this.data;
    try { this.data = JSON.parse(await fs.readFile(this.file, 'utf8')); } catch { this.data = { items: {} }; }
    return this.data;
  }

  async save() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.data));
    await fs.rename(tmp, this.file);
  }

  /** One observation per listing per day; entries older than 180 days are dropped. */
  async record(item, listings, now = Date.now()) {
    const d = await this.load();
    const bucket = (d.items[item] ??= {});
    for (const l of listings) {
      if (!(l.price > 0)) continue;
      const obs = (bucket[l.id] ??= []);
      const last = obs[obs.length - 1];
      if (last && Math.floor(last[0] / DAY) === Math.floor(now / DAY)) last[1] = l.price;
      else obs.push([now, l.price]);
    }
    for (const [id, obs] of Object.entries(bucket)) {
      const kept = obs.filter(([t]) => now - t < 180 * DAY);
      if (kept.length) bucket[id] = kept; else delete bucket[id];
    }
    await this.save();
  }

  /** Typical = median of each distinct listing's latest price within the window. */
  async stats(item, { days = 90, now = Date.now() } = {}) {
    const d = await this.load();
    const prices = [];
    for (const obs of Object.values(d.items[item] ?? {})) {
      const recent = obs.filter(([t]) => now - t <= days * DAY);
      if (recent.length) prices.push(recent[recent.length - 1][1]);
    }
    if (!prices.length) return { n: 0, typical: null, p25: null, min: null, confidence: 'none' };
    return {
      n: prices.length,
      typical: median(prices),
      p25: quantile(prices, 0.25),
      min: Math.min(...prices),
      confidence: prices.length >= 25 ? 'high' : prices.length >= 8 ? 'medium' : 'low',
    };
  }
}
