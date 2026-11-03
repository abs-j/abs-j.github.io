#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp } from './app.js';
import { loadWishlist } from './wishlist.js';
import { renderDigest } from './digest.js';
import { openContext } from './browser.js';
import { loadConfig } from './config.js';

const [cmd, ...args] = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

async function main() {
  if (cmd === 'login') {
    // You sign in by hand in a visible browser; the profile is reused afterwards. No credentials are stored by this tool.
    const ctx = await openContext(loadConfig(), { headless: false });
    const page = await ctx.newPage();
    await page.goto('https://www.facebook.com/marketplace');
    console.log('Sign in to Facebook (and Amazon if you want), then close the browser window.');
    await new Promise((r) => ctx.on('close', r));
    return;
  }
  const app = createApp();
  try {
    if (cmd === 'digest') {
      const wl = await loadWishlist(flag('--wishlist') ?? 'wishlist.json');
      const md = renderDigest(await app.runWishlist(wl));
      const dir = path.join(app.config.dataDir, 'digests');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, `${new Date().toISOString().slice(0, 10)}.md`), md);
      console.log(md);
    } else if (cmd === 'search') {
      const [source, ...q] = args;
      console.log(JSON.stringify(await app.search(source, q.join(' '), { limit: 20 }), null, 2));
    } else if (cmd === 'history') {
      console.log(JSON.stringify(await app.priceHistory(args.join(' ')), null, 2));
    } else {
      console.log('usage: cli.js login | digest [--wishlist file] | search <amazon|marketplace> <query> | history <item>');
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
