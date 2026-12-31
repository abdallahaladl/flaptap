import { Injectable } from '@nestjs/common';
import { AiCatalogService, CatalogProvider, pickDefaultModel } from './ai-engines.catalog.service';
import { AiHttpService, ApiTarget } from './ai-engines.http.service';
import { parseConnectionText, providerForKey, stripEndpoint } from './ai-engines.link-parser';
import { normalizeBaseUrl } from './ai-engines.net';
import { AiAuthStyle, AiEngineError, AiModelInfo, AiWireFormat } from './ai-engines.types';

export interface DetectInput {
  text: string;
  apiKey?: string;
  allowPrivate: boolean;
}

export interface DetectStep {
  ok: boolean;
  text: string;
}

export interface DetectResult {
  /** `ready`: works as is. `needs-key`: reachable, key missing or refused. `failed`: nothing usable found. */
  status: 'ready' | 'needs-key' | 'needs-model' | 'failed';
  providerId: string;
  name: string;
  baseUrl: string;
  format: AiWireFormat;
  authStyle: AiAuthStyle;
  model: string;
  models: AiModelInfo[];
  keyUrl: string;
  /** The key found inside the pasted text. Returned once so the form can hold it; never stored here. */
  foundKey: string;
  steps: DetectStep[];
  message: string;
}

export const FORMAT_NAMES: Record<AiWireFormat, string> = {
  'openai-chat': 'OpenAI Chat',
  'openai-responses': 'OpenAI Responses',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
};

function authFor(format: AiWireFormat, host: string): AiAuthStyle {
  if (/\.azure\.com$/.test(host)) return 'api-key';
  if (format === 'anthropic' && /(^|\.)anthropic\.com$/.test(host)) return 'x-api-key';
  if (format === 'gemini' && /googleapis\.com$/.test(host)) return 'x-goog-api-key';
  return 'bearer';
}

function hostName(url: string): string {
  try {
    const host = new URL(url).hostname;
    if (host === 'localhost' || /^[\d.]+$/.test(host)) return 'Local link';
    const core = host.replace(/^(api|gateway|inference|llm|ai|www)\./, '').split('.')[0];
    return core.charAt(0).toUpperCase() + core.slice(1);
  } catch {
    return 'API link';
  }
}

/** Turns anything pasted into a working connection: who it is, how it talks, and which models it has. */
@Injectable()
export class AiLinkDetectorService {
  constructor(
    private readonly catalog: AiCatalogService,
    private readonly http: AiHttpService,
  ) {}

  async detect(input: DetectInput): Promise<DetectResult> {
    await this.catalog.ready();
    const pasted = parseConnectionText(input.text);
    const apiKey = (input.apiKey || '').trim() || pasted.apiKey;
    const steps: DetectStep[] = [];
    const result: DetectResult = {
      status: 'failed', providerId: '', name: '', baseUrl: '', format: pasted.format || 'openai-chat', authStyle: 'bearer',
      model: pasted.model, models: [], keyUrl: '', foundKey: pasted.apiKey, steps, message: '',
    };

    let known: CatalogProvider | undefined;
    let exact = false;
    if (pasted.url) {
      const match = this.catalog.matchUrl(pasted.url);
      known = match?.provider;
      exact = match?.exact || false;
    } else if (!apiKey) {
      known = this.catalog.search(pasted.name, 1)[0];
    } else {
      // A name typed on its own is a clear choice; otherwise the key's own look says more than the words around it.
      const id = providerForKey(apiKey);
      const byName = () => this.catalog.named(pasted.name);
      const byKey = () => (id ? this.catalog.provider(id) : undefined);
      known = (pasted.apiKey ? byKey() || byName() : byName() || byKey()) || this.catalog.byEnv(pasted.env);
      if (!known) {
        result.message = 'This key does not say which provider it belongs to. Add the provider name or its API link.';
        return result;
      }
    }
    if (!known && !pasted.url) {
      result.message = 'No link was found. Paste the API address, a key, or a provider name.';
      return result;
    }

    if (known) {
      result.providerId = known.id;
      result.name = known.name;
      result.keyUrl = known.doc;
      steps.push({ ok: true, text: `Recognised ${known.name}` });
    } else {
      result.name = hostName(pasted.url);
      steps.push({ ok: true, text: 'New provider, checking how it answers' });
    }

    const attempts = this.attempts(pasted.url, known, exact, pasted.format, pasted.authStyle, input.allowPrivate);
    if (attempts.length === 0) {
      result.message = 'That link cannot be used for AI requests.';
      return result;
    }
    Object.assign(result, attempts[0]);

    let refused: (typeof attempts)[number] | null = null;
    let lastError = '';
    for (const attempt of attempts) {
      const target: ApiTarget = { ...attempt, name: result.name, providerId: result.providerId, apiKey, allowPrivate: input.allowPrivate };
      try {
        const models = await this.http.listModels(target, 9000);
        if (models.length === 0) continue;
        Object.assign(result, attempt, { models });
        break;
      } catch (err: any) {
        lastError = err?.message || String(err);
        if (err instanceof AiEngineError && err.code === 'auth') refused = refused || attempt;
        // A dead host will not answer the other guesses either.
        if (err instanceof AiEngineError && ['network', 'timeout'].includes(err.code)) break;
      }
    }

    if (result.models.length > 0) {
      // Some providers publish their models to everyone, so a list alone does not prove the key.
      const verdict = await this.checkKey(result, apiKey, input.allowPrivate);
      steps.push({ ok: true, text: `${FORMAT_NAMES[result.format]} format, ${result.models.length} models` });
      result.model = result.models.find((m) => m.id === pasted.model)?.id || pickDefaultModel(result.models, result.providerId)?.id || result.models[0].id;
      if (verdict === 'refused') {
        steps.push({ ok: false, text: apiKey ? 'The key was refused' : 'A key is needed' });
        result.status = 'needs-key';
        result.message = apiKey ? 'The provider refused this key. Check that it was copied completely.' : 'Paste your key to finish.';
        return result;
      }
      if (apiKey) steps.push({ ok: true, text: verdict === 'ok' ? 'Key accepted' : 'The key is checked at the first request' });
      if (apiKey && !result.models.some((m) => m.id === pasted.model)) {
        const target: ApiTarget = { ...result, name: result.name, apiKey, allowPrivate: input.allowPrivate };
        const free = result.models.filter((m) => m.costInput === 0 && m.costOutput === 0);
        if (free.length > 0 && (await this.http.hasNoCredits(target).catch(() => false))) {
          result.model = pickDefaultModel(free)!.id;
          steps.push({ ok: true, text: 'No credits on this account yet, so a free model is selected' });
        }
      }
      result.status = 'ready';
      return result;
    }

    if (refused) {
      Object.assign(result, refused);
      const offline = known?.models || [];
      result.models = offline;
      result.model = pasted.model || pickDefaultModel(offline, result.providerId)?.id || '';
      steps.push({ ok: false, text: apiKey ? 'The key was refused' : 'A key is needed' });
      result.status = 'needs-key';
      result.message = apiKey ? 'The provider refused this key. Check that it was copied completely.' : 'Paste your key to finish.';
      return result;
    }

    // No model list. Look for the answer endpoints themselves.
    for (const attempt of attempts) {
      const target: ApiTarget = { ...attempt, name: result.name, providerId: result.providerId, apiKey, allowPrivate: input.allowPrivate };
      const probe = await this.http.probeFormat(target, attempt.format).catch((err: any) => {
        lastError = err?.message || lastError;
        return null;
      });
      if (!probe?.exists) continue;
      Object.assign(result, attempt);
      result.models = known?.models || [];
      result.model = pasted.model || pickDefaultModel(result.models, result.providerId)?.id || '';
      steps.push({ ok: true, text: `${FORMAT_NAMES[attempt.format]} format` });
      if (probe.authFailed) {
        steps.push({ ok: false, text: apiKey ? 'The key was refused' : 'A key is needed' });
        result.status = 'needs-key';
        result.message = apiKey ? 'The provider refused this key. Check that it was copied completely.' : 'Paste your key to finish.';
      } else if (result.model) {
        result.status = 'ready';
      } else {
        result.status = 'needs-model';
        result.message = 'This link does not list its models. Type the model name from its documentation.';
      }
      return result;
    }

    steps.push({ ok: false, text: 'No AI API answered there' });
    result.message = lastError || 'Nothing at this link answers AI requests. Check the address in the provider’s documentation.';
    return result;
  }

  /** Every plausible base link and format, most likely first. */
  private attempts(
    url: string,
    known: CatalogProvider | undefined,
    exact: boolean,
    hinted: AiWireFormat | undefined,
    hintedAuth: AiAuthStyle | undefined,
    allowPrivate: boolean,
  ): Array<{ baseUrl: string; format: AiWireFormat; authStyle: AiAuthStyle }> {
    const out: Array<{ baseUrl: string; format: AiWireFormat; authStyle: AiAuthStyle }> = [];
    const add = (rawUrl: string, format: AiWireFormat) => {
      const baseUrl = normalizeBaseUrl(rawUrl, allowPrivate);
      if (out.some((a) => a.baseUrl === baseUrl && a.format === format)) return;
      out.push({ baseUrl, format, authStyle: hintedAuth || authFor(format, new URL(baseUrl).hostname) });
    };

    const clean = url ? stripEndpoint(url).url : '';
    if (clean) normalizeBaseUrl(clean, allowPrivate);
    if (known?.baseUrl && !known.baseUrl.includes('${')) {
      // Several formats can live side by side; follow the one that was actually pasted.
      const pastedOwn = clean && exact && clean.length >= known.baseUrl.length;
      if (pastedOwn || hinted) add(clean || known.baseUrl, hinted || this.formatAt(known, clean) || known.format);
      add(known.baseUrl, known.format);
      if (!clean) return out;
    }

    const path = new URL(clean).pathname.replace(/\/+$/, '');
    const formats: AiWireFormat[] = hinted
      ? [hinted]
      : /anthropic|claude/i.test(clean)
        ? ['anthropic', 'openai-chat']
        : /v1beta|gemini|generativelanguage/i.test(clean)
          ? ['gemini', 'openai-chat']
          : ['openai-chat', 'anthropic'];
    const bases = /\/(v\d\w*|api|openai)$/i.test(path) ? [clean] : [clean, `${clean}/v1`];
    if (!path) bases.reverse();
    for (const format of formats) for (const base of bases) add(base, format);
    if (!path && !hinted) add(`${clean}/api/v1`, 'openai-chat');
    if (!hinted) for (const base of bases) add(base, 'openai-responses');
    return out;
  }

  /** The format a known provider uses at one particular address. */
  private formatAt(provider: CatalogProvider, url: string): AiWireFormat | undefined {
    if (!url || url === provider.baseUrl) return provider.format;
    const model = provider.models.find((m) => m.baseUrl === url);
    return model ? model.format || provider.format : undefined;
  }

  /**
   * Tells a good key from a bad one without running a model. Many providers list their models to everyone, and some
   * read the request before the key, so the same request is sent with and without it and the answers compared.
   */
  private async checkKey(found: DetectResult, apiKey: string, allowPrivate: boolean): Promise<'ok' | 'refused' | 'unsure'> {
    const NO_ANSWER = { refused: false, passed: false };
    const ask = (key: string, trial?: { model: string; text: string }) =>
      this.http
        .probeFormat({
          name: found.name, providerId: found.providerId, baseUrl: found.baseUrl, format: found.format,
          authStyle: found.authStyle, apiKey: key, allowPrivate,
        }, found.format, trial)
        // Only a complaint about the request itself, or an answer, shows that the key was let through.
        .then((p) => ({ refused: p.authFailed, passed: !p.authFailed && [200, 400, 402, 422, 429].includes(p.status) }), () => NO_ANSWER);

    const [mine, nobody] = await Promise.all([ask(apiKey), apiKey ? ask('') : NO_ANSWER]);
    if (mine.refused) return 'refused';
    // A program on this computer rarely has a key, and a longer request could make it load a model.
    if ((nobody.refused && mine.passed) || found.baseUrl.startsWith('http:')) return 'ok';

    // Some providers name an address for every model. Those served in this link's own format count as well.
    const plain = found.models.filter((m) => !m.baseUrl && !m.format);
    const here = plain.length ? plain : found.models.filter((m) => !m.format || m.format === found.format);
    const model = (pickDefaultModel(here, found.providerId) || here[0])?.id;
    if (!model) return apiKey ? 'unsure' : 'ok';
    if (apiKey) {
      const [mineToo, nobodyToo] = await Promise.all([ask(apiKey, { model, text: '' }), ask('', { model, text: '' })]);
      return mineToo.refused ? 'refused' : nobodyToo.refused && mineToo.passed ? 'ok' : 'unsure';
    }
    // Without a key nobody can be charged, so a one-word request is safe.
    return (await ask('', { model, text: '' })).refused || (await ask('', { model, text: 'Hi' })).refused ? 'refused' : 'ok';
  }
}
