import { validatePayload } from './schema.js';

/**
 * Try rungs in order. A rung returns an array of unvalidated canonical objects.
 * The first rung whose payload validates wins; every attempt is reported so a
 * site change is visible instead of silently returning nothing.
 */
export async function runLadder(rungs, { log = () => {} } = {}) {
  const attempts = [];
  for (const rung of rungs) {
    try {
      const items = await rung.run();
      const v = validatePayload(items);
      attempts.push({ rung: rung.name, total: v.total, valid: v.valid.length, sampleError: v.errors[0] });
      if (v.ok) return { rung: rung.name, listings: v.valid, attempts };
      log(`rung ${rung.name} failed validation (${v.valid.length}/${v.total})${v.errors[0] ? `: ${v.errors[0]}` : ''}`);
    } catch (e) {
      attempts.push({ rung: rung.name, error: e.message });
      if (e.fatal) throw e; // e.g. login required: lower rungs cannot help
      log(`rung ${rung.name} threw: ${e.message}`);
    }
  }
  return { rung: null, listings: [], attempts, failed: true };
}

export const fatal = (message, code) => Object.assign(new Error(message), { fatal: true, code });
