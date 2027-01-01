import { LensDefinition, LensFinding, MsRange } from './lens.types';
import { isFrameLens } from './lens.prompt';

/** Word timings may touch by a rounding error without sharing a word. */
const TOUCH_MS = 20;

/** Most specific first. Only used for lessons read before every expression had a single section. */
const SPECIFIC_FIRST = [
  'idioms', 'slang', 'collocations', 'tech-terms', 'thinking', 'openers', 'fillers', 'opinions', 'creator-moves',
];
const BROADEST = ['vocabulary', 'linking'];

const contains = (outer: MsRange, inner: MsRange) =>
  inner.startMs >= outer.startMs - TOUCH_MS && inner.endMs <= outer.endMs + TOUCH_MS &&
  inner.endMs - inner.startMs < outer.endMs - outer.startMs - TOUCH_MS;

/**
 * Keeps every expression of one video in a single section, so nobody studies it twice. The first section that
 * gets an expression owns it, repeats included, and no word belongs to two items. One thing may overlap: a short
 * expression inside a whole statement, because the statement is studied for something else.
 */
export class LensClaims {
  private readonly owners = new Map<string, string>();
  private readonly lines = new Map<number, LensFinding[]>();
  private readonly frames: Set<string>;

  constructor(lenses: LensDefinition[], findings: LensFinding[] = []) {
    this.frames = new Set(lenses.filter(isFrameLens).map((lens) => lens.id));
    findings.forEach((finding) => this.claim(finding));
  }

  ownerOf(termKey: string): string | undefined {
    return this.owners.get(termKey);
  }

  /** False when the expression belongs to another section, or its words are already part of another item. */
  claim(finding: LensFinding): boolean {
    const owner = this.owners.get(finding.termKey);
    if (owner && owner !== finding.lensId) return false;
    const line = this.lines.get(finding.lineStartMs) || [];
    if (line.some((other) => this.clash(other, finding))) return false;
    this.owners.set(finding.termKey, finding.lensId);
    this.lines.set(finding.lineStartMs, [...line, finding]);
    return true;
  }

  private clash(a: LensFinding, b: LensFinding): boolean {
    if (Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs) <= TOUCH_MS) return false;
    const aFrames = this.frames.has(a.lensId);
    if (aFrames === this.frames.has(b.lensId)) return true;
    return !(aFrames ? contains(a, b) : contains(b, a));
  }
}

/** What the learner sees of a lesson: one section per expression, also where an older version stored several. */
export function onePerExpression(lenses: LensDefinition[], findings: LensFinding[]): LensFinding[] {
  const rank = (lensId: string) => {
    if (BROADEST.includes(lensId)) return 100;
    const at = SPECIFIC_FIRST.indexOf(lensId);
    return at < 0 ? -1 : at;
  };
  const claims = new LensClaims(lenses);
  return [...findings]
    .sort((a, b) => rank(a.lensId) - rank(b.lensId) || a.startMs - b.startMs)
    .filter((finding) => claims.claim(finding))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}
