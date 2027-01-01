/** What one engine can take, used to decide how a large job is split. */
export interface AiWorkLimits {
  contextTokens?: number;
  maxOutputTokens?: number;
  /** Requests that may run at the same time. */
  parallel: number;
  /** Requests are counted instead of paid for, as on free models, so fewer and larger ones are better. */
  scarce: boolean;
}

export const DEFAULT_LIMITS: AiWorkLimits = { parallel: 3, scarce: false };

/** More requests of the same kind would fail the same way. */
const HOPELESS = new Set(['auth', 'quota', 'rate_limit', 'model', 'unsupported', 'unavailable']);

export function isHopeless(err: any): boolean {
  return HOPELESS.has(String(err?.aiCode || ''));
}

/**
 * How many items one request should carry. `usual` is the size that is known to give good answers; a model with
 * a short reply limit gets fewer, so nothing is cut off, and a counted quota gets up to three times as many.
 */
export function itemsPerRequest(usual: number, outputTokensPerItem: number, limits: AiWorkLimits): number {
  const wanted = limits.scarce ? usual * 3 : usual;
  if (!limits.maxOutputTokens) return Math.max(1, wanted);
  // Part of the reply room goes to thinking and to the wrapping JSON.
  const fits = Math.floor((limits.maxOutputTokens * 0.6) / outputTokensPerItem);
  return Math.max(1, Math.min(wanted, fits));
}

export function splitEvery<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, size)) out.push(items.slice(i, i + Math.max(1, size)));
  return out;
}

export interface BatchOutcome<R> {
  /** In the order of the batches. Undefined where a batch failed or was never sent. */
  results: Array<R | undefined>;
  firstError?: any;
}

/**
 * Runs independent requests side by side. When one shows that the engine cannot answer at all, the rest is not sent.
 */
export async function runBatches<T, R>(
  batches: T[],
  options: { parallel: number; failFast?: boolean; signal?: AbortSignal },
  task: (batch: T, index: number) => Promise<R>,
): Promise<BatchOutcome<R>> {
  const results: Array<R | undefined> = new Array(batches.length).fill(undefined);
  let next = 0;
  let stopped = false;
  let firstError: any;
  const worker = async () => {
    while (!stopped && next < batches.length && !options.signal?.aborted) {
      const index = next++;
      try {
        results[index] = await task(batches[index], index);
      } catch (err) {
        firstError = firstError ?? err;
        if (options.failFast || isHopeless(err)) stopped = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, options.parallel), batches.length) }, worker));
  return { results, firstError };
}

/** Joins callers that ask for the same thing at the same time, so it is requested once. */
export class SharedRequests<R> {
  private readonly running = new Map<string, Promise<R>>();

  run(key: string, task: () => Promise<R>): Promise<R> {
    const known = this.running.get(key);
    if (known) return known;
    const job = task().finally(() => this.running.delete(key));
    this.running.set(key, job);
    return job;
  }
}

/** Output one request writes in well under a minute on a fast model; more is worth a second request side by side. */
const QUICK_OUTPUT_TOKENS = 5_000;
/** Past this length a model starts to skip things, whatever its own limit is. */
const LONGEST_OUTPUT_TOKENS = 16_000;

/**
 * In how many parts a job that writes `outputTokens` is done fastest without wasting requests: one while it is
 * short, then as many as the engine answers side by side, and more only when the parts would get too long.
 */
export function partsFor(outputTokens: number, limits: AiWorkLimits): number {
  const room = Math.min(LONGEST_OUTPUT_TOKENS, limits.maxOutputTokens ? limits.maxOutputTokens * 0.6 : Infinity);
  const quick = limits.scarce ? 1 : Math.min(limits.parallel, Math.ceil(outputTokens / QUICK_OUTPUT_TOKENS));
  return Math.max(1, quick, Math.ceil(outputTokens / room));
}
