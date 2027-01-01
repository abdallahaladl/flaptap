import { getLanguage } from '../../../core/ai/languages';
import {
  findLinguisticOption,
  normalizeCefrTag,
  SHARED_CEFR_LEVELS,
  SHARED_STUDY_GOALS,
} from '../../../core/ai/translation-rules.util';
import {
  GeneratedLearningCandidate,
  LearningDomainCategorySpec,
  LearningDomainMetadata,
  LearningExampleItem,
  LearningGenerationContext,
  LearningPatternSlot,
  LearningUsagePattern,
} from '../learning-library.types';
import { ILearningDomainStrategy, LearningPromptBundle } from './learning-domain.interface';

/** Short names the model writes, and what they are stored as. They keep the answer, and the wait, shorter. */
const ITEM_NAMES: Record<string, string> = {
  expr: 'expression', slots: 'patternSlots', loc: 'localizedMeaning', cat: 'categoryId', reg: 'register', say: 'spokenForm',
  sound: 'phoneticBreakdown', mean: 'coreMeaning', stiff: 'textbookEquivalent', when: 'nativeContext', avoid: 'mistakesToAvoid',
  vars: 'variations', combos: 'combinations', uses: 'usagePatterns', ex: 'examples', rel: 'relatedExpressions',
};
const PART_NAMES: Record<string, Record<string, string>> = {
  slots: { x: 'slot', r: 'role', e: 'example' },
  uses: { p: 'pattern', m: 'meaning', e: 'example', z: 'exampleTranslation' },
  ex: { w: 'speakerContext', s: 'sentence', z: 'translation', n: 'explanation' },
};

export function readGeneratedItem(raw: any): any {
  if (!raw || typeof raw !== 'object' || raw.expr === undefined) return raw;
  const rename = (value: any, names: Record<string, string>) =>
    value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [names[k] || k, v])) : value;
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [
      ITEM_NAMES[key] || key,
      PART_NAMES[key] && Array.isArray(value) ? value.map((part) => rename(part, PART_NAMES[key])) : value,
    ]),
  );
}

/**
 * Shared abstract base class providing common prompt schema formatting,
 * exclusion-list injection, and strict defensive candidate normalization
 * across all Learning Library domains.
 */
export abstract class BaseLearningDomainStrategy implements ILearningDomainStrategy {
  abstract readonly id: string;
  abstract readonly metadata: LearningDomainMetadata;

  protected abstract getDomainPersonaPrompt(ctx: LearningGenerationContext): string;
  protected abstract getQualityAndDiversityRules(ctx: LearningGenerationContext): string;

  buildGenerationPrompts(ctx: LearningGenerationContext): LearningPromptBundle {
    const validCategories = this.metadata.categories;
    const focusedCategory =
      ctx.categoryFilter && ctx.categoryFilter !== 'all'
        ? validCategories.find((c) => c.id === ctx.categoryFilter)
        : null;

    const assignedCategories =
      !focusedCategory && Array.isArray(ctx.targetCategories) && ctx.targetCategories.length > 0
        ? validCategories.filter((c) => ctx.targetCategories!.includes(c.id))
        : [];
    const activeCategories = assignedCategories.length > 0 ? assignedCategories : validCategories;

    const categoryLines = activeCategories
      .map((c) => `- ${c.id}: ${c.promptGuidance}`)
      .join('\n');

    // The same for every request of a domain, so providers can reuse it from their cache.
    const systemPrompt = [
      this.getDomainPersonaPrompt(ctx),
      '',
      this.getQualityAndDiversityRules(ctx),
      '',
      'ITEMS',
      '- "expr" is something the learner can say again, never a one-off sentence about a single event.',
      '- REUSABLE FRAMES: where a part changes, put a slot: "run [X] against [Y]", "not me [doing X]", "for what it\'s worth, [X]". Slots are named [X], [Y], [Z] or [doing X]; words of the phrase itself are never in brackets. Fixed terms and reductions need no slot.',
      '- Every item comes from a different family of ideas and has one category, the one that describes it best. No repeats, no inflections of each other.',
      '- General American only: rhotic r, flap T, schwa; American words and spelling.',
      '- Return exactly as many items as asked for. When a category runs dry, take another angle instead of returning fewer.',
      '',
      'FIELDS',
      '- "slots": one entry per slot, in order: "x" its name, "r" what it stands for in 10 words at most, "e" a real filler of 1 to 4 words.',
      '- "loc": what a native speaker of the learner language says for the expression itself, with the same slots and the same register. Never an explanation.',
      '- "cat": category id. "reg": one of the registers given. "tone": 1 word. "level": 2 to 3 words. "cefr": A1 to C2.',
      '- "ipa": between slashes, with primary stress, for the words as they are said.',
      '- "say": one filled spoken line of 3 to 7 words, without brackets. "sound": how it is pronounced, 12 words at most.',
      '- "mean": 16 words at most. "stiff": the textbook way to say it, 3 to 7 words. "when": who says it and where, 12 words at most. "avoid": the usual mistake, 12 words at most.',
      '- "vars": 2 variations, not the expression again. "combos": 2 typical combinations. "rel": 2 related expressions.',
      '- "uses": 1 or 2 usage patterns: "p" the pattern, "m" its meaning in 8 words at most, "e" an example of 12 words at most, "z" the example in the learner language.',
      '- "ex": 2 examples from different situations: "w" where and when in 3 to 6 words, "s" a sentence of 16 words at most with every slot filled, "z" the sentence in the learner language, "n" a note of 8 words at most.',
      '- When the learner language is English, leave out every "z" and write "loc" as a plain English paraphrase.',
      '',
      'OUTPUT: minified JSON and nothing else. {"items":[{"expr":"…","slots":[{"x":"X","r":"…","e":"…"}],"loc":"…","cat":"…","reg":"…","tone":"…","level":"…","cefr":"B2","ipa":"/…/","say":"…","sound":"…","mean":"…","stiff":"…","when":"…","avoid":"…","vars":["…"],"combos":["…"],"uses":[{"p":"…","m":"…","e":"…","z":"…"}],"ex":[{"w":"…","s":"…","z":"…","n":"…"}],"rel":["…"]}]}',
    ].join('\n');

    const language = getLanguage(ctx.targetLanguageCode);
    const levelOpt = findLinguisticOption(SHARED_CEFR_LEVELS, ctx.level);
    const goalOpt = findLinguisticOption(SHARED_STUDY_GOALS, ctx.studyGoal);

    const userPrompt = [
      `Write exactly ${ctx.askCount} ${this.metadata.itemNounPlural} for "${this.metadata.title}".`,
      language.code === 'en'
        ? 'LEARNER LANGUAGE: English'
        : `LEARNER LANGUAGE: ${language.displayLabel}, written as ${language.promptStyle}. Translate what is meant, never word for word; keep names and technical terms in Latin script.`,
      language.tag === 'ar-eg'
        ? 'For example "off the top of my head, [X]" is "من دماغي كده، [X]", never "على راسي"; "fat-finger [X]" is "تدوس على [X] بالغلط".'
        : '',
      focusedCategory
        ? `CATEGORY: ${focusedCategory.id}: ${focusedCategory.promptGuidance}`
        : `CATEGORIES, shared out evenly:\n${categoryLines}`,
      `REGISTERS: ${this.metadata.registers.join(' | ')}`,
      levelOpt.id !== 'all' ? `LEVEL: ${levelOpt.prompt}` : '',
      goalOpt.id !== 'full' ? `STUDY GOAL: ${goalOpt.prompt}` : '',
      ctx.angleHint ? `ANGLE: ${ctx.angleHint}` : '',
      ctx.focusTopic ? `TOPIC: "${ctx.focusTopic}"` : '',
      ctx.preferredRegister ? `PREFERRED REGISTER: ${ctx.preferredRegister}` : '',
      ctx.excludedExpressions.length ? `The learner already has, leave out: ${ctx.excludedExpressions.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      systemPrompt,
      userPrompt,
      temperature: 0.55,
    };
  }

  protected resolveCategory(rawCategory: string, fallbackFilter?: string): LearningDomainCategorySpec {
    const clean = String(rawCategory || '').trim().toLowerCase();
    const byId = this.metadata.categories.find((c) => c.id.toLowerCase() === clean);
    if (byId) return byId;

    const byLabel = this.metadata.categories.find(
      (c) => c.label.toLowerCase() === clean || c.label.toLowerCase().includes(clean),
    );
    if (byLabel) return byLabel;

    if (fallbackFilter && fallbackFilter !== 'all') {
      const filterCat = this.metadata.categories.find((c) => c.id === fallbackFilter);
      if (filterCat) return filterCat;
    }

    return this.metadata.categories[0];
  }

  protected normalizeStringList(rawList: unknown, maxItems = 6): string[] {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of rawList) {
      const clean = String(item || '').replace(/\s+/g, ' ').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= maxItems) break;
    }
    return out;
  }

  protected normalizeUsagePatterns(rawPatterns: unknown): LearningUsagePattern[] {
    if (!Array.isArray(rawPatterns)) return [];
    const out: LearningUsagePattern[] = [];
    for (const entry of rawPatterns) {
      if (!entry || typeof entry !== 'object') continue;
      const pattern = String((entry as any).pattern || '').replace(/\s+/g, ' ').trim();
      const meaning = String((entry as any).meaning || '').replace(/\s+/g, ' ').trim();
      const example = String((entry as any).example || '').replace(/\s+/g, ' ').trim();
      const exampleTranslation = String(
        (entry as any).exampleTranslation || (entry as any).example_translation || (entry as any).translation || '',
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (!pattern) continue;
      out.push({
        pattern,
        meaning,
        example,
        ...(exampleTranslation && exampleTranslation !== example ? { exampleTranslation } : {}),
      });
      if (out.length >= 4) break;
    }
    return out;
  }

  /** Slot names in order of appearance, e.g. "[X] against [Y]" -> ["X", "Y"]. */
  protected extractExpressionSlots(expression: string): string[] {
    const out: string[] = [];
    const re = /\[([^[\]]{1,40})\]/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(String(expression || '')))) {
      const slot = match[1].replace(/\s+/g, ' ').trim();
      if (!slot) continue;
      if (out.some((s) => s.toLowerCase() === slot.toLowerCase())) continue;
      out.push(slot);
      if (out.length >= 4) break;
    }
    return out;
  }

  /** "[doing X]" and "X" are the same slot; "[X]" and "[Y]" are not. */
  protected slotNamesMatch(a: string, b: string): boolean {
    const normalize = (value: string) =>
      String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const left = normalize(a);
    const right = normalize(b);
    if (!left || !right) return false;
    if (left === right) return true;
    const leftTokens = left.split(' ');
    const rightTokens = right.split(' ');
    if (leftTokens.length === 1 || rightTokens.length === 1) {
      return leftTokens[leftTokens.length - 1] === rightTokens[rightTokens.length - 1];
    }
    return left.includes(right) || right.includes(left);
  }

  /**
   * Keep only slots that actually exist in the expression, and guarantee that
   * every expression slot gets a legend entry even when the model omits one.
   */
  protected normalizePatternSlots(rawSlots: unknown, expression: string): LearningPatternSlot[] {
    const expressionSlots = this.extractExpressionSlots(expression);
    if (expressionSlots.length === 0) return [];

    const provided = new Map<string, LearningPatternSlot>();
    if (Array.isArray(rawSlots)) {
      for (const entry of rawSlots) {
        if (!entry || typeof entry !== 'object') continue;
        const rawSlot = String(
          (entry as any).slot || (entry as any).token || (entry as any).name || '',
        )
          .replace(/[[\]]/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!rawSlot) continue;
        const matched = expressionSlots.find((slot) => this.slotNamesMatch(slot, rawSlot));
        if (!matched || provided.has(matched)) continue;
        provided.set(matched, {
          slot: matched,
          role: String((entry as any).role || (entry as any).meaning || (entry as any).represents || '')
            .replace(/\s+/g, ' ')
            .trim(),
          example: String((entry as any).example || (entry as any).filler || (entry as any).sample || '')
            .replace(/\s+/g, ' ')
            .trim(),
        });
        if (provided.size >= 4) break;
      }
    }

    return expressionSlots.map(
      (slot) => provided.get(slot) || { slot, role: '', example: '' },
    );
  }

  protected normalizeExamples(rawExamples: unknown): LearningExampleItem[] {
    if (!Array.isArray(rawExamples)) return [];
    const out: LearningExampleItem[] = [];
    for (const entry of rawExamples) {
      if (typeof entry === 'string') {
        const sentence = entry.replace(/\s+/g, ' ').trim();
        if (sentence) {
          out.push({ speakerContext: 'Everyday Spoken', sentence, explanation: '' });
        }
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;
      const sentence = String((entry as any).sentence || (entry as any).text || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!sentence) continue;
      const translation = String(
        (entry as any).translation ||
          (entry as any).sentenceTranslation ||
          (entry as any).localizedSentence ||
          '',
      )
        .replace(/\s+/g, ' ')
        .trim();
      out.push({
        speakerContext:
          String((entry as any).speakerContext || (entry as any).context || 'Everyday Spoken')
            .replace(/\s+/g, ' ')
            .trim(),
        sentence,
        ...(translation && translation !== sentence ? { translation } : {}),
        explanation: String((entry as any).explanation || (entry as any).note || '')
          .replace(/\s+/g, ' ')
          .trim(),
      });
      if (out.length >= 4) break;
    }
    return out;
  }

  normalizeCandidate(raw: any, ctx: LearningGenerationContext): GeneratedLearningCandidate | null {
    if (!raw || typeof raw !== 'object') return null;
    const expression = String(raw.expression || raw.phrase || raw.term || '')
      .replace(/\s+/g, ' ')
      .trim();
    const coreMeaning = String(raw.coreMeaning || raw.meaning || raw.definition || '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!expression || !coreMeaning) return null;

    const category = this.resolveCategory(
      raw.categoryId || raw.category || '',
      ctx.categoryFilter,
    );

    const rawRegister = String(raw.register || '').replace(/\s+/g, ' ').trim();
    const register =
      rawRegister ||
      ctx.preferredRegister ||
      this.metadata.registers[0] ||
      'Conversational';

    const examples = this.normalizeExamples(raw.examples);
    if (examples.length === 0 && raw.exampleSentence) {
      examples.push({
        speakerContext: 'Everyday Spoken',
        sentence: String(raw.exampleSentence).trim(),
        explanation: '',
      });
    }

    // Slots must be abstract placeholders ([X], [Y], [doing X]). A bracketed
    // literal word ("off the top of my [head]") is not a reusable slot: unwrap
    // it so the title stays canonical and no bogus legend is shown.
    const isValidSlotName = (name: string) =>
      /(^|[^A-Za-z0-9])[XYZ]([^A-Za-z0-9]|$)/i.test(String(name || ''));
    const rawSlotNames = this.extractExpressionSlots(expression);
    const validSlotNames = rawSlotNames.filter(isValidSlotName);
    const cleanedExpression =
      rawSlotNames.length === validSlotNames.length
        ? expression
        : expression.replace(/\[([^[\]]{1,40})\]/g, (match, name) =>
            isValidSlotName(name) ? match : String(name),
          );
    const expressionSlots = this.extractExpressionSlots(cleanedExpression);

    let localizedMeaning = String(raw.localizedMeaning || raw.translation || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (expressionSlots.length === 0) {
      localizedMeaning = localizedMeaning
        .replace(/\[([^[\]]{1,40})\]/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
    }

    // A slot template is not a spoken line. Keep only filled, bracket-free forms.
    let spokenForm = String(raw.spokenForm || raw.spoken_form || '')
      .replace(/\s+/g, ' ')
      .trim();
    const hasBareSlotLetter = expressionSlots.some(
      (slot) =>
        /^[A-Z]$/.test(slot) &&
        new RegExp(`(^|[^A-Za-z])${slot}([^A-Za-z]|$)`).test(spokenForm),
    );
    if (/[[\]]/.test(spokenForm) || hasBareSlotLetter) {
      spokenForm = '';
    } else if (
      expressionSlots.length > 0 &&
      spokenForm.replace(/[[\]]/g, '').toLowerCase() ===
        cleanedExpression.replace(/[[\]]/g, '').toLowerCase()
    ) {
      spokenForm = '';
    }

    const rawLevel = String(raw.level || 'Native Fluency').replace(/\s+/g, ' ').trim();
    const cefr =
      normalizeCefrTag(raw.cefr) ||
      normalizeCefrTag(rawLevel) ||
      normalizeCefrTag(ctx.level);

    return {
      expression: cleanedExpression,
      categoryId: category.id,
      categoryLabel: category.label,
      register,
      tone: String(raw.tone || 'conversational').replace(/\s+/g, ' ').trim(),
      level: rawLevel,
      cefr,
      ipa: String(raw.ipa || '').replace(/\s+/g, ' ').trim(),
      spokenForm,
      phoneticBreakdown: String(raw.phoneticBreakdown || raw.phonetics || '')
        .replace(/\s+/g, ' ')
        .trim(),
      coreMeaning,
      localizedMeaning,
      targetLanguage: getLanguage(ctx.targetLanguageCode).tag,
      textbookEquivalent: String(raw.textbookEquivalent || raw.textbookContrast || '')
        .replace(/\s+/g, ' ')
        .trim(),
      nativeContext: String(raw.nativeContext || raw.usageNote || '').replace(/\s+/g, ' ').trim(),
      mistakesToAvoid: String(raw.mistakesToAvoid || '').replace(/\s+/g, ' ').trim(),
      variations: this.normalizeStringList(raw.variations, 6),
      combinations: this.normalizeStringList(raw.combinations, 6),
      usagePatterns: this.normalizeUsagePatterns(raw.usagePatterns),
      patternSlots: this.normalizePatternSlots(
        raw.patternSlots || raw.slots || raw.pattern_slots,
        cleanedExpression,
      ),
      examples,
      relatedExpressions: this.normalizeStringList(raw.relatedExpressions, 5),
    };
  }
}
