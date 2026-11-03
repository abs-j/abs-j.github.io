import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const rand = (a, b) => a + Math.random() * Math.max(0, b - a);

export async function openContext(config, { headless = config.headless } = {}) {
  await fs.mkdir(config.profileDir, { recursive: true });
  return chromium.launchPersistentContext(config.profileDir, {
    headless,
    executablePath: process.env.DEAL_FINDER_CHROMIUM || undefined,
    viewport: { width: 1366, height: 900 },
    locale: 'en-US',
    args: process.getuid?.() === 0 ? ['--no-sandbox'] : [],
  });
}

let pagesThisRun = 0;
/** Random gap before each navigation, plus a hard cap per run. */
export async function pace(config) {
  if (++pagesThisRun > config.pace.maxPagesPerRun) {
    throw new Error(`page budget of ${config.pace.maxPagesPerRun} per run reached (low-volume guard)`);
  }
  if (pagesThisRun > 1) await sleep(rand(config.pace.minMs, config.pace.maxMs));
}
export const resetPageBudget = () => { pagesThisRun = 0; };

export async function humanScroll(page, config) {
  for (let i = 0; i < config.pace.scrollSteps; i++) {
    await page.mouse.wheel(0, rand(500, 900));
    await sleep(rand(config.pace.minMs / 8, config.pace.maxMs / 8));
  }
}
