import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(overrides = {}) {
  const env = process.env;
  const dataDir = path.resolve(env.DEAL_FINDER_HOME ?? path.join(root, 'data'));
  return {
    root,
    dataDir,
    profileDir: path.join(dataDir, 'profile'), // logged-in browser session lives here
    historyFile: path.join(dataDir, 'history.json'),
    recipesFile: path.join(dataDir, 'recipes.json'),
    actionLog: path.join(dataDir, 'actions.log'),
    headless: env.DEAL_FINDER_HEADED !== '1',
    bases: {
      marketplace: env.DEAL_FINDER_MARKETPLACE_BASE ?? 'https://www.facebook.com',
      amazon: env.DEAL_FINDER_AMAZON_BASE ?? 'https://www.amazon.com',
    },
    // Human-paced: random gap before every navigation, stepped scrolling.
    pace: {
      minMs: Number(env.DEAL_FINDER_MIN_DELAY_MS ?? 4000),
      maxMs: Number(env.DEAL_FINDER_MAX_DELAY_MS ?? 9000),
      scrollSteps: Number(env.DEAL_FINDER_SCROLL_STEPS ?? 4),
      maxPagesPerRun: Number(env.DEAL_FINDER_MAX_PAGES ?? 30),
    },
    keepaKey: env.KEEPA_API_KEY,
    ...overrides,
  };
}
