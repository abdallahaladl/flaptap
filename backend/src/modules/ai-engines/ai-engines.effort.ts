import { AiEngineError, AiModelInfo, AiWireFormat } from './ai-engines.types';

const EFFORT_SCALE = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
/** Token budgets offered for models that take a number of thinking tokens instead of a named level. */
const BUDGETS = [2048, 8192, 16384, 32768];
const LIGHT = new Set(['none', 'minimal', 'off']);

/**
 * Ascending order. Known levels follow the common scale. A level nobody has seen before keeps the
 * place its provider gave it, so a new one between "low" and "medium" does not end up on top.
 */
export function sortEfforts(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const clean = [...new Set(values.map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean))];
  const ranks = (list: string[]) => list.map((v) => EFFORT_SCALE.indexOf(v)).filter((r) => r >= 0);
  const rising = (r: number[]) => r.length > 1 && r.every((v, i) => i === 0 || v > r[i - 1]);
  if (rising(ranks(clean))) return clean;
  const reversed = [...clean].reverse();
  if (rising(ranks(reversed))) return reversed;
  const rank = (v: string) => (EFFORT_SCALE.includes(v) ? EFFORT_SCALE.indexOf(v) : EFFORT_SCALE.length);
  return clean.sort((a, b) => rank(a) - rank(b));
}

/** The offered level closest to the wanted one; ties go to the lighter level. */
export function nearestEffort(wanted: string, offered: string[]): string {
  if (offered.length === 0) return '';
  if (offered.includes(wanted)) return wanted;
  const at = EFFORT_SCALE.indexOf(wanted);
  if (at < 0) return offered[Math.floor((offered.length - 1) / 2)];
  const distance = (e: string) => (EFFORT_SCALE.includes(e) ? Math.abs(EFFORT_SCALE.indexOf(e) - at) : 99);
  return [...offered].sort((a, b) => distance(a) - distance(b) || EFFORT_SCALE.indexOf(a) - EFFORT_SCALE.indexOf(b))[0];
}

/** What a speed preset means for one model. */
export function effortForSpeed(speed: string, offered: string[]): string {
  if (offered.length === 0) return speed === 'fast' ? 'low' : speed === 'deep' ? 'high' : 'medium';
  const thinking = offered.filter((e) => !LIGHT.has(e));
  if (offered.includes('on')) return speed === 'fast' && offered.includes('off') ? 'off' : 'on';
  if (thinking.some(isBudget)) {
    if (speed === 'fast') return offered.includes('off') ? 'off' : thinking[0];
    const wanted = speed === 'deep' ? 16384 : 8192;
    return [...thinking].sort((a, b) => Math.abs(Number(a) - wanted) - Math.abs(Number(b) - wanted))[0];
  }
  const pool = thinking.length ? thinking : offered;
  if (speed === 'fast') return pool[0];
  return nearestEffort(speed === 'deep' ? 'high' : 'medium', pool);
}

export const isBudget = (effort: string): boolean => /^\d+$/.test(effort);

/** Drops abilities the request format of this link has no field for. */
export function fitToFormat(model: AiModelInfo, format: AiWireFormat, openRouter: boolean): AiModelInfo {
  const own = model.format || format;
  const takesBudget = own === 'anthropic' || own === 'gemini' || openRouter;
  const takesToggle = own !== 'openai-responses';
  if ((takesBudget || !model.reasoningBudget) && (takesToggle || !model.reasoningToggle)) return model;
  return {
    ...model,
    reasoningBudget: takesBudget ? model.reasoningBudget : undefined,
    reasoningToggle: takesToggle ? model.reasoningToggle : undefined,
  };
}

/**
 * Every value that can really be sent for a model, in ascending order: its own named levels,
 * a number of thinking tokens, or plain on and off. Empty when nothing can be adjusted.
 */
export function effortChoices(model: AiModelInfo | undefined): string[] {
  if (!model) return [];
  const mayStop = Boolean(model.reasoningToggle) && !model.reasoningRequired;
  if (model.efforts.length > 0) {
    const levels = model.reasoningRequired ? model.efforts.filter((e) => e !== 'none') : model.efforts;
    return mayStop && !levels.includes('none') ? ['off', ...levels] : levels;
  }
  if (model.reasoningBudget) {
    const room = (model.maxOutputTokens || Infinity) / 2;
    return [...(mayStop ? ['off'] : []), ...BUDGETS.filter((n) => n <= room).map(String)];
  }
  return mayStop ? ['off', 'on'] : [];
}

/**
 * The exact effort to send. A preset picks from what the model offers. A level the person picked is
 * sent as it is or refused with the reason, never swapped for a similar one.
 */
export function resolveEffort(speed: string, own: string, model: AiModelInfo | undefined): string {
  const choices = effortChoices(model);
  if (speed !== 'custom') return choices.length ? effortForSpeed(speed, choices) : '';
  if (!own) return '';
  // Nothing is known about a model typed by hand, so the provider is the judge.
  if (!model || model.undocumented || choices.includes(own)) return own;
  throw new AiEngineError(
    choices.length
      ? `${model.id} does not offer the effort "${own}". It offers: ${choices.join(', ')}. Choose one on the AI Engines page.`
      : `${model.id} has no adjustable effort, but "${own}" is set. Set Effort back to the provider default on the AI Engines page.`,
    'unsupported',
  );
}

const THINKING_ROOM: Record<string, number> = {
  off: 0, none: 0, minimal: 2048, low: 4096, medium: 8192, on: 8192, high: 16384, xhigh: 24576, max: 32768,
};

/** Reply space to reserve for thinking, so the answer itself is not cut off. */
export function thinkingRoom(effort: string): number {
  return isBudget(effort) ? Number(effort) : THINKING_ROOM[effort] ?? 8192;
}
