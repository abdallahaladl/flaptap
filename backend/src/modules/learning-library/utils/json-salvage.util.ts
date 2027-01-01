import { JsonItemStream } from '../../../core/ai/json-item-stream';

/**
 * Extracts and repairs JSON responses from LLM output, including salvage
 * of partial item objects if a large batch was truncated near token limits.
 */
export function extractJsonBlock(raw: string): string {
  const text = String(raw || '').trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) {
    return fence[1].trim();
  }

  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }
  return text;
}

export function repairAndParseJson(rawJson: string): any | null {
  try {
    return JSON.parse(rawJson);
  } catch {
    // Attempt lightweight structural repair
  }

  let cleaned = rawJson
    .replace(/,\s*([\]}])/g, '$1')
    .replace(/[\u0000-\u001F]+/g, (m) => (m === '\n' || m === '\r' || m === '\t' ? m : ' '));

  const openBrackets = (cleaned.match(/\[/g) || []).length;
  const closeBrackets = (cleaned.match(/\]/g) || []).length;
  const openBraces = (cleaned.match(/\{/g) || []).length;
  const closeBraces = (cleaned.match(/\}/g) || []).length;

  if (openBrackets > closeBrackets) {
    cleaned += ']'.repeat(openBrackets - closeBrackets);
  }
  if (openBraces > closeBraces) {
    cleaned += '}'.repeat(openBraces - closeBraces);
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

export function parseLearningGenerationResponse(rawText: string): { items: any[] } {
  const extracted = extractJsonBlock(rawText);
  try {
    const direct = JSON.parse(extracted);
    if (Array.isArray(direct)) {
      return { items: direct };
    }
    if (direct && Array.isArray(direct.items)) {
      return { items: direct.items };
    }
  } catch {
    // Fall through to repair and object-level salvage
  }

  const repaired = repairAndParseJson(extracted);
  if (repaired) {
    if (Array.isArray(repaired)) return { items: repaired };
    if (Array.isArray(repaired.items)) return { items: repaired.items };
  }

  const salvaged = new JsonItemStream().push(rawText);
  if (salvaged.length > 0) {
    return { items: salvaged };
  }

  throw new Error('The AI model returned an unstructured response that could not be parsed.');
}
