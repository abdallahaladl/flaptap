/**
 * Studio AI defaults.
 *
 * Gemini 4 Argon is the strongest multilingual structured-extraction model in
 * the OpenCode Go subscription: 1M context, JSON output, excellent Arabic
 * semantic translation, and a high effort tier that materially improves
 * recall. Users can override this from the Studio AI picker; the default only
 * applies to the default OpenCode Go key so BYOK providers keep their own
 * preferred model.
 */
export const STUDIO_AI_DEFAULT_MODEL = 'gemini-4-argon';
export const STUDIO_AI_DEFAULT_VARIANT = 'high';
export const STUDIO_AI_GLOSS_VARIANT = 'low';

export const STUDIO_AI_DEFAULT_KEY_ID = 'env:OPENCODE_GO_API_KEY';

export function isStudioDefaultKey(keyId?: string | null): boolean {
  const id = String(keyId || '').trim();
  return !id || id === STUDIO_AI_DEFAULT_KEY_ID || id.startsWith('env:OPENCODE_GO');
}

export function applyStudioAiDefaults<T extends { keyId?: string; model?: string; variant?: string }>(
  params: T,
  options: { variant?: string } = {},
): T {
  if (!isStudioDefaultKey(params.keyId)) return params;
  return {
    ...params,
    model: String(params.model || '').trim() || STUDIO_AI_DEFAULT_MODEL,
    variant:
      String(params.variant || '').trim() ||
      options.variant ||
      STUDIO_AI_DEFAULT_VARIANT,
  };
}
