import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AiClient } from '../../../core/ai/ai.client';
import { parseModelJsonObject } from '../../../core/ai/parse-json.util';
import { applyStudioAiDefaults } from '../../../core/ai/studio-ai-defaults';
import {
  HistoryItem,
  HistoryRepository,
  LessonTestPack,
  TestQuestionExpression,
  TestQuestionGrammar,
  TestQuestionReading,
} from '../../../core/database/history.repository';
import { AiProvidersService } from '../../ai-providers/ai-providers.service';

const TEST_PACK_VERSION = 1;

export interface TestGenerateOptions {
  userId?: string | null;
  keyId?: string;
  model?: string;
  variant?: string;
}

export interface WritingEvaluationResult {
  score: number;
  isNatural: boolean;
  corrected: string;
  feedback: string;
  nativeAlternative: string;
}

@Injectable()
export class MediaHubTestService {
  private readonly logger = new Logger(MediaHubTestService.name);
  private readonly inFlight = new Map<string, Promise<LessonTestPack>>();

  constructor(
    private readonly ai: AiClient,
    private readonly aiProviders: AiProvidersService,
    private readonly historyRepo: HistoryRepository,
  ) {}

  async generateTestPack(
    historyId: string,
    force = false,
    options: TestGenerateOptions = {},
  ): Promise<{ success: boolean; historyId: string; fromCache: boolean; testPack: LessonTestPack }> {
    if (!historyId) throw new BadRequestException('historyId is required.');
    const item = this.historyRepo.findById(historyId);
    if (!item) throw new NotFoundException(`Lesson "${historyId}" not found.`);

    if (
      !force &&
      item.testPack &&
      item.testPack.version === TEST_PACK_VERSION &&
      (item.testPack.reading.length > 0 ||
        item.testPack.grammar.length > 0 ||
        item.testPack.expressions.length > 0)
    ) {
      return {
        success: true,
        historyId,
        fromCache: true,
        testPack: item.testPack,
      };
    }

    const flightKey = `${historyId}:${options.model || 'default'}`;
    let running = this.inFlight.get(flightKey);
    if (!running) {
      running = this.buildAndPersistTestPack(item, options).finally(() =>
        this.inFlight.delete(flightKey),
      );
      this.inFlight.set(flightKey, running);
    }

    const testPack = await running;
    return {
      success: true,
      historyId,
      fromCache: false,
      testPack,
    };
  }

  private async buildAndPersistTestPack(
    item: HistoryItem,
    options: TestGenerateOptions,
  ): Promise<LessonTestPack> {
    const sentences = (item.sentences || []).slice(0, 120);
    if (sentences.length === 0) {
      throw new BadRequestException('This lesson has no transcript sentences to test.');
    }

    const systemPrompt = [
      'You are an elite American English assessment designer (CEFR / TOEFL / real-world fluency).',
      'Create a concise, rigorous, transcript-grounded assessment pack in ONE JSON object:',
      '1. reading (4-6 items): mix of "mcq" (inference, main point, tone, detail) and "tfng" (True / False / Not Given options: ["True","False","Not Given"]).',
      '2. grammar (3-5 items): realistic sentence transformation, natural spoken structure, or tense/modal usage grounded in the transcript.',
      '3. expressions (3-5 items): realistic everyday scenario choosing the natural American idiom/phrasal verb/expression from the transcript over stiff textbook options.',
      'RULES:',
      '- Every item MUST reference a real [sentenceIndex] from the transcript.',
      '- Never fabricate facts not in the transcript. Wrong options must be plausible.',
      '- Keep explanations under 22 words.',
      '- Output ONLY compact single-line JSON:',
      '{"reading":[{"type":"mcq|tfng","prompt":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"...","sentenceIndex":1}],"grammar":[{"prompt":"...","targetPattern":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"...","sentenceIndex":1}],"expressions":[{"scenario":"...","prompt":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"...","sentenceIndex":1}]}',
    ].join('\n');

    const numbered = sentences.map((s) => `[${s.index}] ${s.text}`).join('\n');
    const exprHint = (item.aiAnalysis?.expressions || [])
      .slice(0, 20)
      .map((e) => `${e.phrase} (${e.meaning})`)
      .join(' | ');

    const userPrompt = [
      `Title: ${item.title || 'Spoken English Lesson'} | Creator: ${item.creator || 'Speaker'}`,
      exprHint ? `Key expressions: ${exprHint}` : '',
      '',
      'Transcript:',
      numbered,
      '',
      'Generate the assessment pack now. Compact JSON only.',
    ]
      .filter(Boolean)
      .join('\n');

    const target = applyStudioAiDefaults({
      keyId: options.keyId,
      model: options.model,
      variant: options.variant,
    });

    let rawContent = '';
    let modelUsed = target.model || this.ai.modelName;
    try {
      const response = await this.aiProviders.executeChat(options.userId, {
        keyId: target.keyId,
        model: target.model,
        variant: target.variant,
        systemPrompt,
        userPrompt,
        temperature: 0.25,
        maxTokens: 6000,
        timeoutMs: 60000,
        json: true,
        allowIntraKeyFailover: true,
      });
      rawContent = response.content;
      modelUsed = `${response.modelUsed}/${response.variantUsed}`;
    } catch (err: any) {
      if (!this.ai.isConfigured()) {
        throw new ServiceUnavailableException(
          err?.message || 'AI Test Generation is temporarily unavailable.',
        );
      }
      const parsedObj = await this.ai.chatJson<any>(systemPrompt, userPrompt, {
        temperature: 0.25,
        maxTokens: 6000,
        timeoutMs: 60000,
        json: true,
        model: target.model,
      });
      rawContent = JSON.stringify(parsedObj);
      modelUsed = this.ai.modelName;
    }

    const parsed = parseModelJsonObject(
      rawContent,
      'The AI test generator returned invalid JSON. Please retry.',
    );

    const maxSent = sentences[sentences.length - 1].index;
    const clampSent = (n: any) =>
      Math.max(1, Math.min(maxSent, Math.floor(Number(n) || 1)));

    const normalizeOptions = (arr: any): string[] =>
      Array.isArray(arr)
        ? arr.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 4)
        : [];

    const reading: TestQuestionReading[] = (Array.isArray(parsed?.reading) ? parsed.reading : [])
      .map((q: any, i: number) => {
        const opts = normalizeOptions(q?.options);
        if (!q?.prompt || opts.length < 2) return null;
        const ci = Math.max(0, Math.min(opts.length - 1, Math.floor(Number(q.correctIndex) || 0)));
        return {
          id: `ai-read-${i + 1}`,
          type: q.type === 'tfng' ? 'tfng' : 'mcq',
          prompt: String(q.prompt).trim(),
          options: opts,
          correctIndex: ci,
          explanation: String(q.explanation || '').trim(),
          sentenceIndex: clampSent(q.sentenceIndex),
        } as TestQuestionReading;
      })
      .filter((x: TestQuestionReading | null): x is TestQuestionReading => Boolean(x));

    const grammar: TestQuestionGrammar[] = (Array.isArray(parsed?.grammar) ? parsed.grammar : [])
      .map((q: any, i: number) => {
        const opts = normalizeOptions(q?.options);
        if (!q?.prompt || opts.length < 2) return null;
        const ci = Math.max(0, Math.min(opts.length - 1, Math.floor(Number(q.correctIndex) || 0)));
        return {
          id: `ai-gram-${i + 1}`,
          prompt: String(q.prompt).trim(),
          targetPattern: String(q.targetPattern || '').trim(),
          options: opts,
          correctIndex: ci,
          explanation: String(q.explanation || '').trim(),
          sentenceIndex: clampSent(q.sentenceIndex),
        } as TestQuestionGrammar;
      })
      .filter((x: TestQuestionGrammar | null): x is TestQuestionGrammar => Boolean(x));

    const expressions: TestQuestionExpression[] = (
      Array.isArray(parsed?.expressions) ? parsed.expressions : []
    )
      .map((q: any, i: number) => {
        const opts = normalizeOptions(q?.options);
        if (!q?.prompt || opts.length < 2) return null;
        const ci = Math.max(0, Math.min(opts.length - 1, Math.floor(Number(q.correctIndex) || 0)));
        return {
          id: `ai-expr-${i + 1}`,
          scenario: String(q.scenario || '').trim(),
          prompt: String(q.prompt).trim(),
          options: opts,
          correctIndex: ci,
          explanation: String(q.explanation || '').trim(),
          sentenceIndex: clampSent(q.sentenceIndex),
        } as TestQuestionExpression;
      })
      .filter((x: TestQuestionExpression | null): x is TestQuestionExpression => Boolean(x));

    const testPack: LessonTestPack = {
      version: TEST_PACK_VERSION,
      generatedAt: new Date().toISOString(),
      aiModel: modelUsed,
      reading,
      grammar,
      expressions,
    };

    if (this.historyRepo.findById(item.id)) {
      this.historyRepo.update(item.id, { testPack });
    }
    this.logger.log(
      `Generated AI TestPack for "${item.title}": ${reading.length} reading, ${grammar.length} grammar, ${expressions.length} expressions`,
    );
    return testPack;
  }

  async evaluateWriting(
    historyId: string,
    payload: { targetPhrase: string; userSentence: string; contextSentence?: string },
    options: TestGenerateOptions = {},
  ): Promise<{ success: boolean; evaluation: WritingEvaluationResult }> {
    if (!historyId) throw new BadRequestException('historyId is required.');
    const item = this.historyRepo.findById(historyId);
    if (!item) throw new NotFoundException(`Lesson "${historyId}" not found.`);

    const targetPhrase = String(payload?.targetPhrase || '').trim();
    const userSentence = String(payload?.userSentence || '').trim();
    if (!userSentence) {
      throw new BadRequestException('Write a sentence before evaluating.');
    }

    const systemPrompt = [
      'You are an encouraging, sharp American English writing coach.',
      'Evaluate the learner sentence for naturalness, grammar, and accurate use of the target expression.',
      'Output ONLY compact JSON:',
      '{"score":0,"isNatural":true,"corrected":"natural corrected version","feedback":"1-2 crisp sentences of coaching","nativeAlternative":"even more native US phrasing"}',
    ].join('\n');

    const userPrompt = [
      `Lesson: ${item.title || 'Spoken English'}`,
      targetPhrase ? `Target phrase/pattern: "${targetPhrase}"` : '',
      payload?.contextSentence ? `Original context: "${payload.contextSentence}"` : '',
      `Learner sentence: "${userSentence}"`,
    ]
      .filter(Boolean)
      .join('\n');

    const target = applyStudioAiDefaults({
      keyId: options.keyId,
      model: options.model,
      variant: options.variant,
    });

    let rawContent = '';
    try {
      const response = await this.aiProviders.executeChat(options.userId, {
        keyId: target.keyId,
        model: target.model,
        variant: target.variant,
        systemPrompt,
        userPrompt,
        temperature: 0.2,
        maxTokens: 600,
        timeoutMs: 25000,
        json: true,
        allowIntraKeyFailover: true,
      });
      rawContent = response.content;
    } catch (err: any) {
      if (!this.ai.isConfigured()) {
        throw new ServiceUnavailableException(
          err?.message || 'AI writing evaluation is temporarily unavailable.',
        );
      }
      const obj = await this.ai.chatJson<any>(systemPrompt, userPrompt, {
        temperature: 0.2,
        maxTokens: 600,
        timeoutMs: 25000,
        json: true,
      });
      rawContent = JSON.stringify(obj);
    }

    const parsed = parseModelJsonObject(rawContent, 'Could not parse AI writing evaluation.');
    return {
      success: true,
      evaluation: {
        score: Math.max(0, Math.min(100, Math.round(Number(parsed?.score) || 75))),
        isNatural: Boolean(parsed?.isNatural ?? Number(parsed?.score) >= 80),
        corrected: String(parsed?.corrected || userSentence).trim(),
        feedback: String(parsed?.feedback || 'Good effort! Check natural phrasing below.').trim(),
        nativeAlternative: String(parsed?.nativeAlternative || parsed?.corrected || userSentence).trim(),
      },
    };
  }
}
