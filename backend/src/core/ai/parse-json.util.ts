/**
 * Tolerant JSON extraction for model responses.
 *
 * Handles reasoning tags, markdown fences, leading prose, trailing commas and
 * common control characters. Throws a clean Error when no object is recoverable.
 */
export function parseModelJsonObject(raw: string, errorMessage = 'The model returned invalid JSON.'): any {
  let text = String(raw || '').trim();
  text = text.replace(/^\s*<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>\s*/i, '').trim();

  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  const firstBrace = text.indexOf('{');
  if (firstBrace > 0) text = text.slice(firstBrace);

  const attempts = [text, text.replace(/,\s*([\]}])/g, '$1').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')];
  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }

  throw new Error(errorMessage);
}
