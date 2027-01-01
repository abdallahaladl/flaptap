/** How much of a line one finding should span. */
export type LensGranularity = 'word' | 'phrase' | 'opening' | 'clause' | 'sentence';

/** Structured, model-facing definition compiled from a learner's plain-language idea. */
export interface LensSpec {
  goal: string;
  include: string[];
  exclude: string[];
  kinds: string[];
  granularity: LensGranularity;
}

/** A reusable extraction mode: what to look for, and how it is coloured in the transcript. */
export interface LensDefinition {
  id: string;
  origin: 'builtin' | 'custom';
  /** True when a built-in lens carries the user's own edits. */
  customized: boolean;
  name: string;
  description: string;
  color: string;
  idea: string;
  spec: LensSpec;
  /** Changes only when the instructions change, so coverage stays valid for cosmetic edits. */
  revision: string;
  sortOrder: number;
}

export interface LensDraft {
  name: string;
  description: string;
  color: string;
  idea: string;
  spec: LensSpec;
}

export interface MsRange {
  startMs: number;
  endMs: number;
}

export interface LensWord extends MsRange {
  word: string;
}

/** One canonical transcript sentence, independent of the lesson's Short/Normal pacing. */
export interface LensLine extends MsRange {
  text: string;
  words: LensWord[];
}

/** Inclusive line indexes of one model request. */
export interface LineRef {
  from: number;
  to: number;
}

export type LensRegister = 'slang' | 'casual' | 'neutral' | 'professional' | 'academic';

export interface LensFinding extends MsRange {
  id: string;
  lensId: string;
  termKey: string;
  quote: string;
  kind: string;
  cefr: string;
  register: LensRegister;
  lineText: string;
  lineStartMs: number;
  lineEndMs: number;
}

export interface LensCard {
  lensId: string;
  termKey: string;
  language: string;
  meaning: string;
  gloss: string;
  explanation: string;
  ipa: string;
  spokenForm: string;
  soundTip: string;
  example: string;
  exampleGloss: string;
  alternatives: string[];
}

export interface LensCoverage extends MsRange {
  lensId: string;
}

/** Standard reads once; thorough reads in shorter parts and sends a second reader for what was missed. */
export type LensDepth = 'standard' | 'thorough';

export type LensRunStatus = 'running' | 'completed' | 'partial' | 'cancelled' | 'failed' | 'interrupted';

export interface LensRunRecord extends MsRange {
  id: string;
  lessonId: string;
  lensIds: string[];
  language: string;
  status: LensRunStatus;
  totalChunks: number;
  doneChunks: number;
  failedChunks: number;
  /** Different expressions, however often each one is said. */
  itemCount: number;
  durationMs: number;
  error: string;
  createdAt: string;
  /** Share of the lines already read, 0 to 1. Only known while the run is live. */
  progress?: number;
}

export type LensRunEvent =
  | { type: 'progress'; run: LensRunRecord }
  | { type: 'items'; run: LensRunRecord; findings: LensFinding[]; cards: LensCard[] }
  | { type: 'coverage'; run: LensRunRecord; coverage: LensCoverage[] }
  | { type: 'done'; run: LensRunRecord };

/** What a run would cost, shown before it starts. */
export interface LensRunEstimate {
  requests: number;
  items: number;
}

export interface LensLessonState {
  findings: LensFinding[];
  cards: LensCard[];
  coverage: LensCoverage[];
  knownTerms: string[];
  runs: LensRunRecord[];
  activeRunId: string | null;
}
