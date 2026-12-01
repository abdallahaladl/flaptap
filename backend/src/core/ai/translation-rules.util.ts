import { ResolvedLanguage } from './languages';

/**
 * Shared linguistic & translation prompt contracts consumed by both
 * Anything to Phrases (american-extractor) and Generate Phrases (learning-library).
 *
 * Single source of truth for:
 * - Natural living Egyptian Arabic (عامية مصرية مهذبة وطبيعية) vs. 170+ world languages
 * - Standalone expression/term translation rules (with or without reusable [X] slots)
 * - Idiomatic full-sentence translation rules (never literal word-for-word)
 * - CEFR level catalog & normalization
 * - Study goal catalog
 */

export interface LinguisticOptionSpec {
  id: string;
  label: string;
  shortLabel: string;
  prompt: string;
}

export const SHARED_CEFR_LEVELS: LinguisticOptionSpec[] = [
  {
    id: 'all',
    label: 'Adaptive (All levels)',
    shortLabel: 'All levels',
    prompt:
      'Calibrate adaptively across CEFR A1–C2 to surface the highest-value, most teachable American English items.',
  },
  {
    id: 'a1_a2',
    label: 'A1–A2 · Foundational',
    shortLabel: 'A1–A2',
    prompt:
      'Target CEFR A1–A2: Focus on practical foundational everyday expressions, high-frequency spoken phrases, and clear building blocks.',
  },
  {
    id: 'b1_b2',
    label: 'B1–B2 · Intermediate fluency',
    shortLabel: 'B1–B2',
    prompt:
      'Target CEFR B1–B2: Focus on natural everyday fluency builders, practical idioms, conversational pivots, and everyday/workplace collocations.',
  },
  {
    id: 'b2_c2',
    label: 'B2–C2 · Advanced native',
    shortLabel: 'B2–C2',
    prompt:
      'Target CEFR B2–C2: Skip basic A1–B1 phrasing; focus on nuanced native idioms, subtle tone shifts, rapid reductions, and high-register or street-native expressions.',
  },
  {
    id: 'a1',
    label: 'A1 · Beginner',
    shortLabel: 'A1',
    prompt: 'Target CEFR A1 (Beginner): Foundational high-frequency phrases and core spoken building blocks.',
  },
  {
    id: 'a2',
    label: 'A2 · Elementary',
    shortLabel: 'A2',
    prompt: 'Target CEFR A2 (Elementary): Everyday practical expressions, routine social phrasing, and basic phrasal verbs.',
  },
  {
    id: 'b1',
    label: 'B1 · Intermediate',
    shortLabel: 'B1',
    prompt: 'Target CEFR B1 (Intermediate): Everyday idioms, practical phrasal verbs, and natural conversational connectors.',
  },
  {
    id: 'b2',
    label: 'B2 · Upper-Intermediate',
    shortLabel: 'B2',
    prompt: 'Target CEFR B2 (Upper-Intermediate): Expressive idioms, nuanced verbs, and natural everyday/workplace collocations.',
  },
  {
    id: 'c1',
    label: 'C1 · Advanced',
    shortLabel: 'C1',
    prompt: 'Target CEFR C1 (Advanced): Sophisticated vocabulary, nuanced idioms, subtle tone shifts, and native-level collocations.',
  },
  {
    id: 'c2',
    label: 'C2 · Mastery',
    shortLabel: 'C2',
    prompt: 'Target CEFR C2 (Mastery): Rare, culturally rich, ultra-idiomatic, native-level American English expressions.',
  },
];

export const SHARED_STUDY_GOALS: LinguisticOptionSpec[] = [
  {
    id: 'full',
    label: 'Full study guide (Default)',
    shortLabel: 'Full study',
    prompt: 'Provide a balanced, thorough breakdown covering meaning, social context, pronunciation, and natural examples.',
  },
  {
    id: 'speaking',
    label: 'Speaking & pronunciation',
    shortLabel: 'Speaking',
    prompt: 'Prioritize spoken delivery, General American rhythm, Flap-T /ɾ/, reductions, linking, and natural conversational cadence.',
  },
  {
    id: 'workplace',
    label: 'Workplace & tech meetings',
    shortLabel: 'Workplace',
    prompt: 'Tailor examples and social context toward US standups, Slack threads, design reviews, and professional diplomacy.',
  },
  {
    id: 'active_recall',
    label: 'Pitfalls & active recall',
    shortLabel: 'Recall & pitfalls',
    prompt: 'Highlight crisp contrasts with stiff textbook English and call out the exact non-native traps learners should avoid.',
  },
];

const CEFR_RE = /\b(A1|A2|B1|B2|C1|C2)\b/i;

export function normalizeCefrTag(raw: unknown): string {
  const match = String(raw || '').match(CEFR_RE);
  return match ? match[1].toUpperCase() : '';
}

export function findLinguisticOption(
  catalog: LinguisticOptionSpec[],
  id?: string,
): LinguisticOptionSpec {
  const clean = String(id || '').trim().toLowerCase();
  return catalog.find((item) => item.id === clean) || catalog[0];
}

export function buildTermTranslationGuidance(
  language: ResolvedLanguage,
  options: { preserveSlots?: boolean; multiSense?: boolean } = {},
): string {
  if (language.code === 'en') {
    return 'Target language is English only (no translation fields needed).';
  }

  const slotClause = options.preserveSlots
    ? ' Keep every square-bracket slot ([X], [Y], etc.) mapped 1:1 — never add or drop a slot.'
    : '';
  const multiSenseClause = options.multiSense
    ? language.code === 'ar'
      ? ' When the item has multiple common meanings/senses in English, list ALL of its core general meanings separated by Arabic commas (،) — e.g. for "sound": "صوت، سليم، موثوق، متين، يبدو"; for "put the onus on someone": "يحمّل المسؤولية لحد، يرمي العبء على حد".'
      : ' When the item has multiple common meanings/senses in English, list ALL of its core general meanings separated by commas (,).'
    : '';

  const isEgyptian = language.tag === 'ar-eg';
  const calibration =
    isEgyptian && options.preserveSlots
      ? ' Calibration: "off the top of my head, [X]" -> "من دماغي كده، [X]" (never "على راسي"); "pull the receipts on [X]" -> "هات الأدلة على [X]"; "fat-finger [X]" -> "تدوس على [X] بالغلط".'
      : '';

  return (
    `Write "localizedMeaning" as the standalone equivalent of ONLY the expression/term itself in ${language.displayLabel} using ${language.promptStyle}.` +
    slotClause +
    ' Capture the real spoken/contextual meaning natives actually mean — NEVER wooden literal dictionary rendering, NEVER distort or omit core meaning, NEVER explain the sentence, and NEVER add meta-commentary.' +
    calibration +
    multiSenseClause
  );
}

export function buildSentenceTranslationGuidance(
  language: ResolvedLanguage,
  fieldNames: string[],
): string {
  if (language.code === 'en') {
    return 'Target language is English only (leave sentence translation fields empty or omitted).';
  }

  const fieldsLabel = fieldNames.map((f) => `"${f}"`).join(' & ');
  return (
    `Translate every English example/context sentence into ${fieldsLabel} in ${language.displayLabel} using ${language.promptStyle}. ` +
    'CREATOR-VOICE FIDELITY: Render each line as if the original English creator naturally said that exact thought in this language and dialect — translating idioms, phrasal verbs, and expressions by their true contextual meaning so the learner understands how every piece works inside the sentence, while preserving 100% of the speaker’s facts, tone, and nuance (never robotic literal calques, never distort or drop details). Keep proper names and English technical terms in Latin script.'
  );
}

export function buildSubtitleTranslationSystemPrompt(language: ResolvedLanguage): string {
  return [
    `You are an elite native audiovisual translator working into ${language.displayLabel}.`,
    `TARGET DIALECT & VOICE: ${language.promptStyle}.`,
    'RULES:',
    '1. CREATOR VOICE & CONTEXTUAL MEANING: Translate as if the original English speaker/creator natively spoke this exact thought in the target dialect. Translate idioms, phrasal verbs, slang, and expressions by their real situational meaning in context (never wooden word-for-word calques); resolve pronouns, gender, and speaker intent from surrounding lines.',
    '2. STRICT FIDELITY: Preserve 100% of the speaker’s factual meaning, nuance, emphasis, and register — never invent content, never omit details, and never distort or over-exaggerate.',
    ...(language.code === 'ar' && language.dialect === 'msa'
      ? ['3. ARABIC STYLE: Use active, vibrant Modern Standard Arabic (فصحى معاصرة رشيقة) — avoid passive calques like "تم ... من قِبل".']
      : []),
    '4. PRESERVE LATIN TERMS: Keep proper nouns, brands, URLs, numbers, and technical/dev terms & acronyms (AI, API, LLM, GPU, Docker, React, CSS) in Latin script without added quotes or brackets.',
    '5. OUTPUT: Compact JSON only (no translator notes, no context lines): {"translations":{"<id>":"<subtitle>"}}',
  ].join('\n');
}

export function buildWordLookupTranslationGuidance(
  language: ResolvedLanguage,
  scope: 'word' | 'phrase' | 'sentence',
): { generalInstruction: string; contextInstruction: string; scopeInstruction: string } {
  const voice = `${language.displayLabel} (${language.promptStyle})`;
  if (scope === 'sentence') {
    return {
      generalInstruction:
        'Treat the selected excerpt as connected discourse: explain its overall meaning and give one natural, context-faithful translation.',
      contextInstruction: `Translate into ${voice} as if the original speaker said this exact thought naturally — capturing idioms and expressions by their true meaning without distorting or omitting any detail.`,
      scopeInstruction:
        'The learner selected a full spoken excerpt inside a transcript. Explain its meaning and discourse function in context rather than listing dictionary senses of each word.',
    };
  }
  return {
    generalInstruction: `First provide common general meanings ("generalTranslation") in ${voice} covering everyday and alternative senses regardless of this sentence context.`,
    contextInstruction: `Translate into ${voice} strictly according to its true situational meaning in this exact sentence (never a wooden literal dictionary gloss, and never distorting the speaker’s intent).`,
    scopeInstruction:
      scope === 'phrase'
        ? 'The learner selected a multi-word phrase. Treat it as one phrasal unit (phrasal verb, idiom, collocation, or fixed chunk) when that is what the context implies.'
        : 'Explain the requested English word strictly according to its exact sense in the given context.',
  };
}
