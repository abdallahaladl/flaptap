import { effortChoices } from './ai-engines.effort';
import { AiModelChange, AiModelInfo } from './ai-engines.types';

const MAX_CHANGES = 200;

const list = (values: string[]) => (values.length ? values.join(', ') : 'none');
const yesNo = (value: boolean | undefined) => (value === undefined ? undefined : value ? 'yes' : 'no');

/** What became different about one model, in words. Empty when nothing a request depends on changed. */
function differences(before: AiModelInfo, after: AiModelInfo): string[] {
  const out: string[] = [];
  const note = (label: string, a: unknown, b: unknown) => {
    // A fact the provider stopped or started publishing is not a change of the model.
    if (a !== undefined && b !== undefined && a !== b) out.push(`${label}: ${a} → ${b}`);
  };
  note('effort', list(effortChoices(before)), list(effortChoices(after)));
  note('default effort', before.defaultEffort, after.defaultEffort);
  note('name', before.name, after.name);
  note('context', before.contextTokens, after.contextTokens);
  note('longest answer', before.maxOutputTokens, after.maxOutputTokens);
  note('reads images', yesNo(before.vision), yesNo(after.vision));
  note('structured output', yesNo(before.structuredOutput), yesNo(after.structuredOutput));
  note('input price', before.costInput, after.costInput);
  note('output price', before.costOutput, after.costOutput);
  if (before.params && after.params) {
    const gained = after.params.filter((p) => !before.params!.includes(p));
    const lost = before.params.filter((p) => !after.params!.includes(p));
    if (gained.length) out.push(`now accepts ${gained.join(', ')}`);
    if (lost.length) out.push(`no longer accepts ${lost.join(', ')}`);
  }
  return out;
}

/** Compares two model lists of one provider. The first list ever read is a starting point, not news. */
export function compareModels(before: AiModelInfo[], after: AiModelInfo[], at: string): AiModelChange[] {
  if (before.length === 0 || after.length === 0) return [];
  const old = new Map(before.map((m) => [m.id, m]));
  const now = new Map(after.map((m) => [m.id, m]));
  const added = after.filter((m) => !old.has(m.id));
  const removed = before.filter((m) => !now.has(m.id));
  const out: AiModelChange[] = [];

  for (const gone of removed) {
    // The permanent name survives a rename, so it proves that two entries are the same model.
    const next = gone.canonicalId ? added.find((m) => m.canonicalId === gone.canonicalId) : undefined;
    if (next) {
      added.splice(added.indexOf(next), 1);
      out.push({ kind: 'renamed', modelId: gone.id, renamedTo: next.id, detail: `${gone.id} → ${next.id}`, at });
    } else out.push({ kind: 'removed', modelId: gone.id, detail: gone.name, at });
  }
  for (const m of added) out.push({ kind: 'added', modelId: m.id, detail: m.name, at });
  for (const m of after) {
    const was = old.get(m.id);
    if (!was) continue;
    const detail = differences(was, m);
    if (detail.length) out.push({ kind: 'changed', modelId: m.id, detail: detail.join('; '), at });
    if (m.expiresAt && m.expiresAt !== was.expiresAt) out.push({ kind: 'expires', modelId: m.id, detail: m.expiresAt, at });
  }
  return out;
}

export function mergeChanges(fresh: AiModelChange[], saved: AiModelChange[]): AiModelChange[] {
  return [...fresh, ...saved].slice(0, MAX_CHANGES);
}

/** Why a model that used to be listed is missing now. Undefined for a model that never was. */
export function whyGone(changes: AiModelChange[], modelId: string): AiModelChange | undefined {
  return changes.find((c) => c.modelId === modelId && (c.kind === 'removed' || c.kind === 'renamed'));
}
