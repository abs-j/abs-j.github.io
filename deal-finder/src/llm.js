// Minimal Anthropic Messages API client. Only used by the last-resort paths
// (vision rung, extractor repair, photo condition). Plain fetch, no SDK.

export const hasModel = () => Boolean(process.env.ANTHROPIC_API_KEY);

export async function callModel({ system, content, maxTokens = 4096 }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.DEAL_FINDER_MODEL ?? 'claude-sonnet-5-5',
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  return body.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

export function extractJson(text) {
  const fenced = /```(?:json|js|javascript)?\s*([\s\S]*?)```/.exec(text);
  const src = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(src);
  } catch {
    const m = /[[{][\s\S]*[\]}]/.exec(src);
    if (!m) throw new Error('model returned no JSON');
    return JSON.parse(m[0]);
  }
}

export function extractCode(text) {
  const fenced = /```(?:js|javascript)?\s*([\s\S]*?)```/.exec(text);
  return (fenced ? fenced[1] : text).trim();
}
