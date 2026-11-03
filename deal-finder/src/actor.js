import fs from 'node:fs/promises';

/**
 * Actor helpers: a numbered element list so the model picks IDs, never pixels.
 * Anything that sends, buys, pays or offers needs explicit confirmation.
 */
export async function listElements(page) {
  return page.evaluate(() => {
    const sel = 'a[href],button,input,textarea,select,[role=button],[role=link],[role=textbox],[contenteditable=true]';
    const out = [];
    document.querySelectorAll('[data-df-id]').forEach((e) => e.removeAttribute('data-df-id'));
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.display === 'none') continue;
      const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      const id = out.length + 1;
      el.setAttribute('data-df-id', String(id));
      out.push({ id, tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || el.type || undefined, name, href: el.getAttribute('href') || undefined });
      if (out.length >= 200) break;
    }
    return out;
  });
}

export const SENSITIVE = /\b(buy( now)?|purchase|place (your )?order|pay|checkout|send|submit|make offer|offer|message|confirm|add to cart)\b/i;

export async function act(page, { id, action, text, submit = false, confirm = false }, { logFile } = {}) {
  const loc = page.locator(`[data-df-id="${id}"]`);
  if (!(await loc.count())) return { ok: false, error: `element ${id} not found; call list_elements again` };
  const name = (await loc.first().evaluate((el) => (el.getAttribute('aria-label') || el.innerText || el.value || '').trim())).slice(0, 80);
  const sensitive = (action === 'click' && SENSITIVE.test(name)) || (action === 'type' && submit);
  if (sensitive && confirm !== true) {
    return { ok: false, needsConfirmation: true, element: { id, name }, action, text, message: 'Ask the user to approve this exact action, then repeat with confirm: true.' };
  }
  if (action === 'click') await loc.first().click({ timeout: 5000 });
  else if (action === 'type') {
    await loc.first().fill(text ?? '', { timeout: 5000 });
    if (submit) await loc.first().press('Enter');
  } else return { ok: false, error: `unknown action ${action}` };
  if (logFile) await fs.appendFile(logFile, `${new Date().toISOString()} ${action} #${id} "${name}" confirm=${confirm}${action === 'type' ? ` text=${JSON.stringify(text)}` : ''}\n`).catch(() => {});
  return { ok: true, element: { id, name }, action, url: page.url() };
}
