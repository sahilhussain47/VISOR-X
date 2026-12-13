export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

const VALID_GEMINI_MODEL_RE = /^gemini-(?:2\.5|3(?:\.\d+)?|4)-[a-z0-9-]+$/i;

export interface ResolvedGeminiModel {
  model: string;
  usedDefaultFallback: boolean;
}

export function resolveGeminiModel(rawModel?: string | null): ResolvedGeminiModel {
  if (!rawModel) {
    return { model: DEFAULT_GEMINI_MODEL, usedDefaultFallback: false };
  }

  const trimmed = rawModel.trim().replace(/^models\//i, '');
  if (!trimmed) {
    return { model: DEFAULT_GEMINI_MODEL, usedDefaultFallback: false };
  }

  const lower = trimmed.toLowerCase();
  if (DEPRECATED_MODELS.has(lower) || !VALID_GEMINI_MODEL_RE.test(lower)) {
    return { model: DEFAULT_GEMINI_MODEL, usedDefaultFallback: true };
  }

  return { model: lower, usedDefaultFallback: false };
}
