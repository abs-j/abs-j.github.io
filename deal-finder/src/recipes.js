import fs from 'node:fs/promises';
import path from 'node:path';

/** Cached in-page extractor functions (source text), keyed by site. */
export class Recipes {
  constructor(file) { this.file = file; }
  async #read() {
    try { return JSON.parse(await fs.readFile(this.file, 'utf8')); } catch { return {}; }
  }
  async get(site) { return (await this.#read())[site] ?? null; }
  async put(site, patch) {
    const all = await this.#read();
    all[site] = { ...all[site], ...patch, updatedAt: new Date().toISOString() };
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(this.file, JSON.stringify(all, null, 2));
  }
}
