/* ==========================================================================
   FLAPTAP STUDIO — COMPREHENSIVE MULTI-SKILL TESTING HUB (studio-test-engine.js)
   9 Skill Modules: Mixed Quiz · Listening · Pronunciation · Speaking
                    Vocabulary · Expressions · Grammar · Reading · Writing
   0ms Local Deterministic Engine + Optional On-Demand AI Deep Assessment
   ========================================================================== */

(function (global) {
  'use strict';

  const SKILLS = [
    { id: 'mixed', label: 'Mixed Quiz', desc: 'Adaptive cross-skill exam' },
    { id: 'listening', label: 'Listening', desc: 'Audio cloze & acoustic precision' },
    { id: 'pronunciation', label: 'Pronunciation', desc: 'Connected speech & speech check' },
    { id: 'speaking', label: 'Speaking', desc: 'Shadow recall & voice compare' },
    { id: 'vocabulary', label: 'Vocabulary', desc: 'Contextual meaning & gaps' },
    { id: 'expressions', label: 'Expressions', desc: 'Idioms, phrasal verbs & usage' },
    { id: 'grammar', label: 'Grammar', desc: 'Word order & reusable patterns' },
    { id: 'reading', label: 'Reading', desc: 'Comprehension & inference' },
    { id: 'writing', label: 'Writing', desc: 'Paraphrase, diff & AI feedback' },
  ];

  const STOPWORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'if', 'so', 'as', 'at', 'by', 'for', 'in', 'of',
    'on', 'to', 'up', 'out', 'off', 'from', 'with', 'into', 'over', 'after', 'that', 'this',
    'these', 'those', 'it', 'its', 'he', 'she', 'they', 'we', 'you', 'i', 'me', 'my', 'your',
    'our', 'their', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has',
    'had', 'do', 'does', 'did', 'will', 'would', 'can', 'could', 'should', 'may', 'might',
    'not', 'no', 'yes', 'just', 'very', 'really', 'all', 'some', 'any', 'more', 'than', 'when',
    'where', 'what', 'who', 'why', 'how', 'there', 'here', 'then', 'now', 'also', 'even',
  ]);

  const state = {
    skill: 'mixed',
    lessonId: null,
    questionIndexBySkill: {},
    answersByQid: {},
    resultsByQid: {},
    writingFeedbackByQid: {},
    listenLevel: 'medium',
    clozeInputsByQid: {},
    grammarBuiltByQid: {},
    speechResultByQid: {},
    recognizing: false,
    recognition: null,
    generatingAi: false,
    evaluatingWriting: false,
    questionCacheKey: '',
    questionBank: null,
  };

  function bridge() {
    return global.FlaptapStudioBridge || null;
  }

  function escapeHtml(value) {
    if (global.FlaptapUtils?.escapeHtml) return global.FlaptapUtils.escapeHtml(value);
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normWord(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[’']/g, "'")
      .replace(/[^a-z0-9']/g, '');
  }

  function shuffleWithSeed(arr, seedNum) {
    const out = [...arr];
    let seed = (Number(seedNum) || 17) * 9301 + 49297;
    for (let i = out.length - 1; i > 0; i--) {
      seed = (seed * 9301 + 49297) % 233280;
      const j = seed % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function extractContentWords(sentences) {
    const seen = new Set();
    const list = [];
    for (const s of sentences) {
      const words = String(s.text || '').split(/\s+/);
      for (const raw of words) {
        const clean = raw.replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, '');
        const lower = clean.toLowerCase();
        if (clean.length < 4 || STOPWORDS.has(lower) || seen.has(lower)) continue;
        seen.add(lower);
        list.push({
          word: clean,
          lower,
          sentence: s,
        });
      }
    }
    return list;
  }

  function maskPhraseInSentence(sentenceText, targetPhrase) {
    const cleanTarget = String(targetPhrase || '').trim();
    if (!cleanTarget || !sentenceText) return sentenceText;
    const escaped = cleanTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(sentenceText)) {
      return sentenceText.replace(re, '______');
    }
    const lowerIdx = sentenceText.toLowerCase().indexOf(cleanTarget.toLowerCase());
    if (lowerIdx >= 0) {
      return `${sentenceText.slice(0, lowerIdx)}______${sentenceText.slice(lowerIdx + cleanTarget.length)}`;
    }
    return `${sentenceText} [______]`;
  }

  function buildQuestionBank(item) {
    if (!item) return {};
    const sentences = Array.isArray(item.sentences) ? item.sentences : [];
    const analysis = item.aiAnalysis || null;
    const testPack = item.testPack || null;
    const sentMap = new Map(sentences.map((s) => [Number(s.index), s]));
    const contentWords = extractContentWords(sentences);

    // 1. LISTENING (Cloze items covering rich transcript lines)
    const listening = sentences
      .filter((s) => String(s.text || '').trim().split(/\s+/).length >= 4)
      .slice(0, 12)
      .map((s, idx) => ({
        id: `listen-${s.index}`,
        skill: 'listening',
        type: 'cloze',
        sentenceIndex: Number(s.index),
        timeRange: s.timeRange || '',
        startSec: Number(s.startSec),
        endSec: Number(s.endSec),
        text: s.text,
        prompt: `Listen to line #${String(s.index).padStart(2, '0')} and complete the missing words.`,
        order: idx,
      }));

    // 2. PRONUNCIATION (Connected speech first, else fast/key spoken lines)
    const pronFromCoach = (analysis?.connectedSpeech || []).slice(0, 10).map((c, idx) => {
      const s = sentMap.get(Number(c.sentenceIndex)) || sentences[0];
      return {
        id: `pron-c-${idx}`,
        skill: 'pronunciation',
        type: 'speech',
        sentenceIndex: Number(c.sentenceIndex || s?.index || 1),
        startSec: Number(c.phraseStartSec || s?.startSec),
        endSec: Number(c.phraseEndSec || s?.endSec),
        phrase: c.exactPhrase || s?.text || '',
        targetText: c.exactPhrase || s?.text || '',
        contextText: s?.text || '',
        spokenForm: c.spokenForm || '',
        ipa: c.spokenIpa || '',
        hint: `${c.phenomenon || 'Connected Speech'}: ${c.mechanics || 'Blend words naturally at native cadence.'}`,
      };
    });
    const pronFallback =
      pronFromCoach.length > 0
        ? pronFromCoach
        : sentences.slice(0, 6).map((s, idx) => ({
            id: `pron-s-${s.index}`,
            skill: 'pronunciation',
            type: 'speech',
            sentenceIndex: Number(s.index),
            startSec: Number(s.startSec),
            endSec: Number(s.endSec),
            phrase: s.text,
            targetText: s.text,
            contextText: s.text,
            spokenForm: '',
            ipa: '',
            hint: 'Match rhythm, word stress, and natural linking across this sentence.',
            order: idx,
          }));

    // 3. SPEAKING (Shadowing & A/B compare drills)
    const speaking = sentences
      .filter((s) => String(s.text || '').trim().split(/\s+/).length >= 4)
      .slice(0, 10)
      .map((s) => {
        const lang = bridge()?.getTranslationLanguage?.('studio_shadow');
        const trans = lang && lang !== 'none' ? bridge()?.getSentenceTranslation?.(s.index, lang) : '';
        return {
          id: `speak-${s.index}`,
          skill: 'speaking',
          type: 'record-ab',
          sentenceIndex: Number(s.index),
          startSec: Number(s.startSec),
          endSec: Number(s.endSec),
          targetText: s.text,
          translationHtml: trans || '',
          hint: 'Listen once, record yourself at natural speed, then run A/B compare.',
        };
      });

    // 4. VOCABULARY
    const vocabCoach = (analysis?.vocabulary || []).slice(0, 10);
    const vocabulary = [];
    if (vocabCoach.length >= 2) {
      vocabCoach.forEach((v, idx) => {
        const s = sentMap.get(Number(v.sentenceIndex));
        const distractors = vocabCoach
          .filter((_, j) => j !== idx)
          .map((o) => o.term)
          .slice(0, 3);
        while (distractors.length < 3 && contentWords.length > distractors.length) {
          const cand = contentWords[(idx * 3 + distractors.length) % contentWords.length]?.word;
          if (cand && normWord(cand) !== normWord(v.term) && !distractors.includes(cand)) {
            distractors.push(cand);
          } else {
            distractors.push(['nuance', 'subtlety', 'leverage', 'clarify'][distractors.length % 4]);
          }
        }
        const options = shuffleWithSeed([v.term, ...distractors.slice(0, 3)], idx + 11);
        vocabulary.push({
          id: `vocab-c-${idx}`,
          skill: 'vocabulary',
          type: 'mcq',
          sentenceIndex: Number(v.sentenceIndex || 1),
          startSec: Number(v.phraseStartSec || s?.startSec),
          endSec: Number(v.phraseEndSec || s?.endSec),
          prompt: s ? maskPhraseInSentence(s.text, v.term) : `Choose the word meaning: "${v.definition || ''}"`,
          subPrompt: v.definition ? `Meaning: ${v.definition}` : 'Choose the word that fits naturally:',
          options,
          correctAnswer: v.term,
          explanation: `${v.term}${v.ipa ? ` (${v.ipa})` : ''}: ${v.definition || ''} ${v.spokenNote || ''}`.trim(),
        });
      });
    } else {
      contentWords.slice(0, 8).forEach((cw, idx) => {
        const distractors = contentWords
          .filter((other, j) => j !== idx && other.lower !== cw.lower)
          .map((other) => other.word)
          .slice(0, 3);
        while (distractors.length < 3) {
          distractors.push(['context', 'moment', 'factor', 'aspect'][distractors.length % 4]);
        }
        vocabulary.push({
          id: `vocab-w-${idx}`,
          skill: 'vocabulary',
          type: 'mcq',
          sentenceIndex: Number(cw.sentence.index),
          startSec: Number(cw.sentence.startSec),
          endSec: Number(cw.sentence.endSec),
          prompt: maskPhraseInSentence(cw.sentence.text, cw.word),
          subPrompt: 'Complete the line from the transcript with the original word:',
          options: shuffleWithSeed([cw.word, ...distractors], idx + 23),
          correctAnswer: cw.word,
          explanation: `Original line #${cw.sentence.index}: "${cw.sentence.text}"`,
        });
      });
    }

    // 5. EXPRESSIONS (AI deep pack expressions OR Study Guide expressions)
    const expressions = [];
    if (Array.isArray(testPack?.expressions) && testPack.expressions.length > 0) {
      testPack.expressions.forEach((q, idx) => {
        expressions.push({
          id: q.id || `expr-ai-${idx}`,
          skill: 'expressions',
          type: 'mcq',
          sentenceIndex: 1,
          prompt: q.prompt,
          subPrompt: q.targetPhrase ? `Target expression: "${q.targetPhrase}"` : '',
          options: Array.isArray(q.options) ? q.options : [],
          correctAnswer: (q.options || [])[Number(q.correctIndex) || 0] || '',
          explanation: q.explanation || '',
          isAiGenerated: true,
        });
      });
    } else {
      const exprList = analysis?.expressions || [];
      exprList.slice(0, 10).forEach((ex, idx) => {
        const s = sentMap.get(Number(ex.sentenceIndex));
        const distractors = exprList
          .filter((_, j) => j !== idx)
          .map((o) => o.meaning)
          .filter(Boolean)
          .slice(0, 3);
        const fallbackMeanings = [
          'To postpone a plan until further notice without setting a date',
          'To avoid mentioning an obvious difficulty in polite company',
          'To handle an unexpected complication calmly and efficiently',
        ];
        while (distractors.length < 3) {
          distractors.push(fallbackMeanings[distractors.length % fallbackMeanings.length]);
        }
        expressions.push({
          id: `expr-c-${idx}`,
          skill: 'expressions',
          type: 'mcq',
          sentenceIndex: Number(ex.sentenceIndex || 1),
          startSec: Number(ex.phraseStartSec || s?.startSec),
          endSec: Number(ex.phraseEndSec || s?.endSec),
          prompt: `What does "${ex.phrase}" mean in line #${ex.sentenceIndex}?`,
          subPrompt: s ? `"${s.text}"` : '',
          options: shuffleWithSeed([ex.meaning, ...distractors.slice(0, 3)], idx + 31),
          correctAnswer: ex.meaning,
          explanation: `${ex.phrase} — ${ex.usageNote || ex.meaning}${ex.nativeContrast ? ` (Contrast: ${ex.nativeContrast})` : ''}`,
        });
      });
    }

    // 6. GRAMMAR (AI testPack.grammar + Interactive Word-Order Reconstruction from transcript/grammarPatterns)
    const grammar = [];
    if (Array.isArray(testPack?.grammar) && testPack.grammar.length > 0) {
      testPack.grammar.forEach((q, idx) => {
        grammar.push({
          id: q.id || `gram-ai-${idx}`,
          skill: 'grammar',
          type: 'mcq',
          sentenceIndex: 1,
          prompt: q.prompt,
          subPrompt: q.pattern ? `Structure: ${q.pattern}` : '',
          options: Array.isArray(q.options) ? q.options : [],
          correctAnswer: (q.options || [])[Number(q.correctIndex) || 0] || '',
          explanation: q.explanation || '',
          isAiGenerated: true,
        });
      });
    }
    const gramSents = sentences
      .filter((s) => {
        const wc = String(s.text || '').trim().split(/\s+/).length;
        return wc >= 5 && wc <= 12;
      })
      .slice(0, 6);
    gramSents.forEach((s, idx) => {
      const tokens = String(s.text || '').trim().split(/\s+/);
      const pattern = (analysis?.grammarPatterns || []).find((g) => Number(g.sentenceIndex) === Number(s.index));
      const patternLabel = pattern?.patternFrame || pattern?.phrase || pattern?.pattern || '';
      grammar.push({
        id: `gram-order-${s.index}`,
        skill: 'grammar',
        type: 'word-order',
        sentenceIndex: Number(s.index),
        startSec: Number(s.startSec),
        endSec: Number(s.endSec),
        prompt: patternLabel
          ? `Arrange the words using pattern: "${patternLabel}"`
          : `Reconstruct the exact natural spoken sentence from line #${s.index}:`,
        subPrompt: pattern?.explanation || 'Click words in order to rebuild the native structure.',
        tokens,
        shuffledTokens: shuffleWithSeed(tokens.map((w, i) => ({ w, id: i })), s.index * 7 + idx),
        targetText: s.text,
        explanation: patternLabel ? `${patternLabel}: ${pattern.explanation || ''}` : `Natural order: "${s.text}"`,
      });
    });

    // 7. READING (AI testPack.reading + 0ms deterministic contextual comprehension)
    const reading = [];
    if (Array.isArray(testPack?.reading) && testPack.reading.length > 0) {
      testPack.reading.forEach((q, idx) => {
        reading.push({
          id: q.id || `read-ai-${idx}`,
          skill: 'reading',
          type: 'mcq',
          sentenceIndex: Number((q.evidenceSentences || [])[0] || 1),
          prompt: q.prompt,
          subPrompt: q.evidenceSentences?.length
            ? `Evidence lines: ${q.evidenceSentences.map((n) => `#${n}`).join(', ')}`
            : '',
          options: Array.isArray(q.options) ? q.options : [],
          correctAnswer: (q.options || [])[Number(q.correctIndex) || 0] || '',
          explanation: q.explanation || '',
          isAiGenerated: true,
        });
      });
    } else {
      const sampleSents = sentences.filter((s) => String(s.text || '').trim().split(/\s+/).length >= 6).slice(0, 6);
      sampleSents.forEach((s, idx) => {
        const distractors = sentences
          .filter((o) => Number(o.index) !== Number(s.index) && String(o.text || '').length > 20)
          .slice(idx % 3, (idx % 3) + 3)
          .map((o) => o.text);
        const prevLine = sentMap.get(Number(s.index) - 1);
        const nextLine = sentMap.get(Number(s.index) + 1);
        const contextStr = [prevLine ? `#${prevLine.index}: "${prevLine.text}"` : '', nextLine ? `#${nextLine.index}: "${nextLine.text}"` : '']
          .filter(Boolean)
          .join('  ···  ');
        if (distractors.length >= 2 && contextStr) {
          reading.push({
            id: `read-ctx-${s.index}`,
            skill: 'reading',
            type: 'mcq',
            sentenceIndex: Number(s.index),
            startSec: Number(s.startSec),
            endSec: Number(s.endSec),
            prompt: `Which line logically bridges this part of the transcript around line #${s.index}?`,
            subPrompt: contextStr,
            options: shuffleWithSeed([s.text, ...distractors.slice(0, 3)], s.index + 41),
            correctAnswer: s.text,
            explanation: `Exact transcript line #${s.index}: "${s.text}"`,
          });
        }
      });
    }

    // 8. WRITING (Express target expressions / sentences in own words + word-diff + AI evaluation)
    const writing = [];
    const exprWrites = (analysis?.expressions || []).slice(0, 5);
    exprWrites.forEach((ex, idx) => {
      const s = sentMap.get(Number(ex.sentenceIndex));
      writing.push({
        id: `write-expr-${idx}`,
        skill: 'writing',
        type: 'writing',
        sentenceIndex: Number(ex.sentenceIndex || 1),
        targetPhrase: ex.phrase,
        contextSentence: s?.text || '',
        referenceText: ex.example || s?.text || '',
        prompt: `Write a natural American English sentence using "${ex.phrase}".`,
        subPrompt: `Meaning: ${ex.meaning || ''}${s?.text ? ` · Context: "${s.text}"` : ''}`,
      });
    });
    if (writing.length === 0) {
      sentences
        .filter((s) => String(s.text || '').trim().split(/\s+/).length >= 5)
        .slice(0, 4)
        .forEach((s) => {
          writing.push({
            id: `write-s-${s.index}`,
            skill: 'writing',
            type: 'writing',
            sentenceIndex: Number(s.index),
            targetPhrase: s.text,
            contextSentence: s.text,
            referenceText: s.text,
            prompt: `Recall & rewrite line #${s.index} accurately from memory or paraphrase it naturally:`,
            subPrompt: `Tip: Play line #${s.index} once, then type without looking back.`,
            startSec: Number(s.startSec),
            endSec: Number(s.endSec),
          });
        });
    }

    // 9. MIXED QUIZ (Balanced multi-skill exam pulled across ready skills)
    const mixed = [];
    [listening[0], vocabulary[0], expressions[0], reading[0], grammar[0], vocabulary[1], listening[1], expressions[1], grammar[1], reading[1], writing[0]]
      .filter(Boolean)
      .forEach((q, idx) => {
        mixed.push({ ...q, mixedOrder: idx, originSkill: q.skill });
      });

    return {
      mixed,
      listening,
      pronunciation: pronFallback,
      speaking,
      vocabulary,
      expressions,
      grammar,
      reading,
      writing,
    };
  }

  function ensureBank(item) {
    if (!item) return {};
    const stamp = [
      item.id,
      item.sentences?.length || 0,
      item.aiAnalysis?.analyzedAt || '',
      item.testPack?.generatedAt || '',
    ].join('|');
    if (state.questionCacheKey !== stamp || !state.questionBank) {
      state.questionCacheKey = stamp;
      state.questionBank = buildQuestionBank(item);
      if (state.lessonId !== item.id) {
        state.lessonId = item.id;
        state.questionIndexBySkill = {};
        state.answersByQid = {};
        state.resultsByQid = {};
        state.clozeInputsByQid = {};
        state.grammarBuiltByQid = {};
        state.writingFeedbackByQid = {};
        state.speechResultByQid = {};
      }
    }
    return state.questionBank;
  }

  function getPersistedTestProgress() {
    return bridge()?.getTestProgress?.() || { completedIds: [], scoresBySkill: {} };
  }

  async function recordQuestionOutcome(question, passed) {
    if (!question?.id) return;
    state.resultsByQid[question.id] = passed ? 'correct' : 'incorrect';
    const current = getPersistedTestProgress();
    const completedSet = new Set(Array.isArray(current.completedIds) ? current.completedIds : []);
    if (passed) completedSet.add(question.id);

    const skillKey = question.originSkill || question.skill || state.skill;
    const bank = ensureBank(bridge()?.getItem?.());
    const skillQs = bank[skillKey] || [];
    const correctCount = skillQs.filter((q) => state.resultsByQid[q.id] === 'correct' || completedSet.has(q.id)).length;
    const totalCount = skillQs.length;
    const prevBest = Number(current.scoresBySkill?.[skillKey]?.bestPct || 0);
    const pct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

    const scoresBySkill = {
      ...(current.scoresBySkill || {}),
      [skillKey]: {
        correct: correctCount,
        total: totalCount,
        bestPct: Math.max(prevBest, pct),
      },
    };

    try {
      await bridge()?.saveTestProgress?.({
        completedIds: Array.from(completedSet),
        scoresBySkill,
      });
    } catch {}
    render();
  }

  function playQuestionClip(q) {
    const b = bridge();
    if (!b || !q) return;
    if (Number.isFinite(q.startSec) && Number.isFinite(q.endSec) && q.endSec > q.startSec) {
      b.playRange(q.startSec, q.endSec, { forceMode: 'once', label: q.targetPhrase || q.phrase || `Line #${q.sentenceIndex}`, sentIndex: q.sentenceIndex });
    } else if (Number.isFinite(q.sentenceIndex)) {
      b.playSentence(q.sentenceIndex, { forceMode: 'once' });
    }
  }

  function renderClozeExercise(q, isDone) {
    const tokens = String(q.text || '').trim().split(/\s+/).filter(Boolean);
    const level = state.listenLevel || 'medium';
    const ratio = level === 'easy' ? 0.25 : level === 'hard' ? 0.65 : 0.45;
    const step = Math.max(2, Math.round(1 / ratio));
    const savedMap = state.clozeInputsByQid[q.id] || {};
    const status = state.resultsByQid[q.id];

    const bodyHtml = tokens
      .map((tok, idx) => {
        const clean = tok.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '');
        const shouldBlank = clean.length >= 3 && (idx % step === 1 || (level === 'hard' && idx % 2 === 0));
        if (!shouldBlank) return `<span class="test-cloze-word">${escapeHtml(tok)}</span>`;
        const val = savedMap[idx] ?? '';
        const normAns = normWord(val);
        const normTarget = normWord(clean);
        let cls = 'test-cloze-input';
        if (status) {
          cls += normAns === normTarget ? ' is-correct' : ' is-wrong';
        }
        const widthCh = Math.max(5, Math.min(16, clean.length + 2));
        return `<input type="text" class="${cls}" data-cloze-qid="${escapeHtml(q.id)}" data-cloze-idx="${idx}" data-cloze-expected="${escapeHtml(clean)}" value="${escapeHtml(val)}" style="width:${widthCh}ch" autocomplete="off" spellcheck="false" aria-label="Missing word ${idx + 1}" />`;
      })
      .join(' ');

    return `
      <div class="test-level-strip" role="group" aria-label="Listening difficulty">
        <button type="button" class="test-level-pill${level === 'easy' ? ' active' : ''}" data-test-listen-level="easy">Easy</button>
        <button type="button" class="test-level-pill${level === 'medium' ? ' active' : ''}" data-test-listen-level="medium">Medium</button>
        <button type="button" class="test-level-pill${level === 'hard' ? ' active' : ''}" data-test-listen-level="hard">Hard</button>
        <button type="button" class="btn-vox btn-xs" data-test-play-q="${escapeHtml(q.id)}">Play Clip</button>
      </div>
      <div class="test-cloze-stage">${bodyHtml}</div>
      <div class="test-action-row">
        <button type="button" class="btn-vox btn-sm" data-test-check-cloze="${escapeHtml(q.id)}">Check Answers</button>
        <button type="button" class="btn-secondary btn-sm" data-test-reveal-cloze="${escapeHtml(q.id)}">Reveal</button>
        ${isDone ? '<span class="test-badge-done">Mastered ✓</span>' : ''}
      </div>
    `;
  }

  function renderMcqExercise(q, isDone) {
    const picked = state.answersByQid[q.id];
    const result = state.resultsByQid[q.id];
    const opts = Array.isArray(q.options) ? q.options : [];

    return `
      ${Number.isFinite(q.sentenceIndex) ? `<div class="test-clip-row"><button type="button" class="btn-secondary btn-xs" data-test-play-q="${escapeHtml(q.id)}">Hear Line #${q.sentenceIndex}</button>${q.isAiGenerated ? '<span class="test-ai-tag">AI Deep Question</span>' : ''}</div>` : ''}
      <div class="test-mcq-list">
        ${opts
          .map((opt, idx) => {
            const selected = picked === opt;
            const isCorrect = result && opt === q.correctAnswer;
            const isWrongPick = result && selected && opt !== q.correctAnswer;
            const cls = [
              'test-mcq-option',
              selected ? 'is-selected' : '',
              isCorrect ? 'is-correct' : '',
              isWrongPick ? 'is-wrong' : '',
            ].filter(Boolean).join(' ');
            return `<button type="button" class="${cls}" data-test-mcq-qid="${escapeHtml(q.id)}" data-test-mcq-val="${escapeHtml(opt)}">
              <span class="test-mcq-letter">${String.fromCharCode(65 + idx)}</span>
              <span class="test-mcq-text">${escapeHtml(opt)}</span>
            </button>`;
          })
          .join('')}
      </div>
      ${
        result
          ? `<div class="test-feedback ${result === 'correct' ? 'is-pass' : 'is-fail'}">
              <strong>${result === 'correct' ? 'Correct!' : `Answer: ${escapeHtml(q.correctAnswer)}`}</strong>
              ${q.explanation ? `<p>${escapeHtml(q.explanation)}</p>` : ''}
            </div>`
          : ''
      }
      ${isDone && !result ? '<span class="test-badge-done">Previously mastered ✓</span>' : ''}
    `;
  }

  function renderWordOrderExercise(q, isDone) {
    const built = state.grammarBuiltByQid[q.id] || [];
    const usedIds = new Set(built.map((item) => item.id));
    const result = state.resultsByQid[q.id];

    return `
      <div class="test-clip-row">
        <button type="button" class="btn-secondary btn-xs" data-test-play-q="${escapeHtml(q.id)}">Hear Reference</button>
        <button type="button" class="btn-secondary btn-xs" data-test-reset-order="${escapeHtml(q.id)}">Clear</button>
      </div>
      <div class="test-order-tray" aria-label="Assembled sentence">
        ${
          built.length > 0
            ? built.map((tok, pos) => `<button type="button" class="test-order-chip is-placed" data-test-unplace="${escapeHtml(q.id)}" data-pos="${pos}">${escapeHtml(tok.w)}</button>`).join('')
            : '<span class="test-order-placeholder">Click words below in natural order…</span>'
        }
      </div>
      <div class="test-order-bank">
        ${q.shuffledTokens
          .map((tok) => {
            const used = usedIds.has(tok.id);
            return `<button type="button" class="test-order-chip${used ? ' is-used' : ''}" data-test-place="${escapeHtml(q.id)}" data-tok-id="${tok.id}" data-tok-w="${escapeHtml(tok.w)}" ${used ? 'disabled' : ''}>${escapeHtml(tok.w)}</button>`;
          })
          .join('')}
      </div>
      <div class="test-action-row">
        <button type="button" class="btn-vox btn-sm" data-test-check-order="${escapeHtml(q.id)}" ${built.length === 0 ? 'disabled' : ''}>Check Structure</button>
        ${isDone ? '<span class="test-badge-done">Mastered ✓</span>' : ''}
      </div>
      ${
        result
          ? `<div class="test-feedback ${result === 'correct' ? 'is-pass' : 'is-fail'}">
              <strong>${result === 'correct' ? 'Exact match!' : 'Check word order'}</strong>
              <p>${escapeHtml(q.explanation || q.targetText)}</p>
            </div>`
          : ''
      }
    `;
  }

  function renderSpeechPronunciationExercise(q, isDone) {
    const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
    const srSupported = Boolean(SpeechRec);
    const speechRes = state.speechResultByQid[q.id];
    const result = state.resultsByQid[q.id];

    return `
      <div class="test-pron-card">
        <div class="test-pron-phrase" dir="ltr">${escapeHtml(q.phrase)}</div>
        ${q.spokenForm || q.ipa ? `<div class="test-pron-meta">${q.spokenForm ? `<span class="test-spoken-pill">Spoken: ${escapeHtml(q.spokenForm)}</span>` : ''}${q.ipa ? `<span class="test-ipa-pill ltr-num">${escapeHtml(q.ipa)}</span>` : ''}</div>` : ''}
        ${q.contextText && q.contextText !== q.phrase ? `<p class="test-pron-context">In line #${q.sentenceIndex}: “${escapeHtml(q.contextText)}”</p>` : ''}
        <p class="test-pron-hint">${escapeHtml(q.hint || '')}</p>
      </div>
      <div class="test-action-row">
        <button type="button" class="btn-vox btn-sm" data-test-play-q="${escapeHtml(q.id)}">Hear Native Speed</button>
        ${
          srSupported
            ? `<button type="button" class="btn-secondary btn-sm${state.recognizing ? ' is-recording' : ''}" data-test-speech-check="${escapeHtml(q.id)}">${state.recognizing ? 'Listening… Stop' : 'Speak & Check'}</button>`
            : ''
        }
        <button type="button" class="btn-secondary btn-sm" data-test-rec-toggle="${escapeHtml(q.id)}">Record Voice</button>
        ${bridge()?.hasRecording?.() ? `<button type="button" class="btn-secondary btn-sm" data-test-rec-play="1">Play Mine</button>` : ''}
        <button type="button" class="btn-secondary btn-sm" data-test-self-pass="${escapeHtml(q.id)}">${isDone || result === 'correct' ? 'Mastered ✓' : 'I Nailed This'}</button>
      </div>
      ${
        speechRes
          ? `<div class="test-feedback ${speechRes.accuracy >= 70 ? 'is-pass' : 'is-fail'}">
              <strong>Heard: "${escapeHtml(speechRes.transcript)}" (${speechRes.accuracy}% match)</strong>
              <p>${speechRes.accuracy >= 70 ? 'Clear articulation and stress!' : 'Try slowing down slightly on connected sounds and repeat.'}</p>
            </div>`
          : ''
      }
    `;
  }

  function renderSpeakingAbExercise(q, isDone) {
    const hasRec = Boolean(bridge()?.hasRecording?.());
    return `
      <div class="test-speak-stage">
        <p class="test-speak-line">${escapeHtml(q.targetText)}</p>
        ${q.translationHtml ? `<p class="test-speak-trans">${q.translationHtml}</p>` : ''}
        <p class="test-pron-hint">${escapeHtml(q.hint)}</p>
      </div>
      <div class="test-action-row">
        <button type="button" class="btn-vox btn-sm" data-test-play-q="${escapeHtml(q.id)}">1. Play Native</button>
        <button type="button" class="btn-secondary btn-sm" data-test-rec-toggle="${escapeHtml(q.id)}">2. Record Yourself</button>
        <button type="button" class="btn-secondary btn-sm" data-test-rec-play="1" ${hasRec ? '' : 'disabled'}>3. Play Mine</button>
        <button type="button" class="btn-secondary btn-sm" data-test-self-pass="${escapeHtml(q.id)}">${isDone ? 'Mastered ✓' : 'Complete Drill'}</button>
      </div>
    `;
  }

  function renderWritingExercise(q, isDone) {
    const draft = state.answersByQid[q.id] || '';
    const fb = state.writingFeedbackByQid[q.id];
    const aiEval = fb?.aiEval || null;
    return `
      <div class="test-write-box">
        <textarea class="test-write-input" rows="3" data-write-qid="${escapeHtml(q.id)}" placeholder="Write your response in natural English...">${escapeHtml(draft)}</textarea>
        <div class="test-action-row">
          ${Number.isFinite(q.startSec) ? `<button type="button" class="btn-secondary btn-sm" data-test-play-q="${escapeHtml(q.id)}">Hear Context</button>` : ''}
          <button type="button" class="btn-secondary btn-sm" data-test-write-local="${escapeHtml(q.id)}">Check Locally</button>
          <button type="button" class="btn-vox btn-sm" data-test-write-ai="${escapeHtml(q.id)}" ${state.evaluatingWriting ? 'disabled' : ''}>${state.evaluatingWriting ? 'Evaluating…' : 'Evaluate with AI'}</button>
          ${isDone ? '<span class="test-badge-done">Completed ✓</span>' : ''}
        </div>
        ${
          fb?.localMsg
            ? `<div class="test-feedback ${fb.localPass ? 'is-pass' : 'is-fail'}"><strong>${escapeHtml(fb.localTitle)}</strong><p>${escapeHtml(fb.localMsg)}</p></div>`
            : ''
        }
        ${
          aiEval
            ? `<div class="test-feedback ${aiEval.isNatural ? 'is-pass' : 'is-fail'}">
                <strong>AI Score: ${Number(aiEval.score || 0)}/100 · ${aiEval.isNatural ? 'Natural Native Usage' : 'Needs Polish'}</strong>
                <p>${escapeHtml(aiEval.feedback || '')}</p>
                ${aiEval.corrected ? `<p class="test-write-alt"><span>Corrected:</span> ${escapeHtml(aiEval.corrected)}</p>` : ''}
                ${aiEval.nativeAlternative ? `<p class="test-write-alt"><span>More native:</span> ${escapeHtml(aiEval.nativeAlternative)}</p>` : ''}
              </div>`
            : ''
        }
      </div>
    `;
  }

  function render() {
    const panel = document.getElementById('mode-panel-test');
    if (!panel) return;
    const item = bridge()?.getItem?.();
    if (!item) {
      panel.innerHTML = '<div class="test-empty-state"><p>Open a lesson to launch the Testing Hub.</p></div>';
      return;
    }

    const bank = ensureBank(item);
    const prog = getPersistedTestProgress();
    const completedSet = new Set(Array.isArray(prog.completedIds) ? prog.completedIds : []);
    const activeSkill = SKILLS.some((s) => s.id === state.skill) ? state.skill : 'mixed';
    const questions = bank[activeSkill] || [];
    const curIdx = Math.max(0, Math.min(questions.length - 1, Number(state.questionIndexBySkill[activeSkill] || 0)));
    state.questionIndexBySkill[activeSkill] = curIdx;
    const q = questions[curIdx] || null;

    const totalCompleted = completedSet.size;
    const totalPool = SKILLS.filter((s) => s.id !== 'mixed').reduce((sum, s) => sum + ((bank[s.id] || []).length), 0);
    const overallPct = totalPool > 0 ? Math.min(100, Math.round((totalCompleted / totalPool) * 100)) : 0;
    const hasAiPack = Boolean(item.testPack);
    const activeMeta = SKILLS.find((s) => s.id === activeSkill) || SKILLS[0];

    let exerciseHtml = '';
    if (!q) {
      exerciseHtml = `
        <div class="test-empty-skill">
          <h3>${escapeHtml(activeMeta.label)} Questions Need Extracted Study Material</h3>
          <p>${activeSkill === 'expressions' ? 'Extract the Study Guide or generate an AI Deep Assessment to practice expressions and idioms from this transcript.' : 'No drills available for this skill yet.'}</p>
          <div class="test-action-row">
            <button type="button" class="btn-vox btn-sm" id="test-empty-open-guide">Open Study Guide</button>
            <button type="button" class="btn-secondary btn-sm" id="test-empty-gen-ai">Generate AI Deep Assessment</button>
          </div>
        </div>
      `;
    } else {
      const isDone = completedSet.has(q.id);
      let body = '';
      if (q.type === 'cloze') body = renderClozeExercise(q, isDone);
      else if (q.type === 'mcq') body = renderMcqExercise(q, isDone);
      else if (q.type === 'word-order') body = renderWordOrderExercise(q, isDone);
      else if (q.type === 'speech') body = renderSpeechPronunciationExercise(q, isDone);
      else if (q.type === 'record-ab') body = renderSpeakingAbExercise(q, isDone);
      else if (q.type === 'writing') body = renderWritingExercise(q, isDone);

      exerciseHtml = `
        <article class="test-question-card" data-test-qid="${escapeHtml(q.id)}">
          <div class="test-q-head">
            <div class="test-q-meta">
              <span class="test-q-skill">${escapeHtml((q.originSkill || q.skill || activeSkill).toUpperCase())}</span>
              <span class="test-q-counter ltr-num">Question ${curIdx + 1} of ${questions.length}</span>
            </div>
            <div class="test-q-nav">
              <button type="button" class="btn-secondary btn-xs" id="test-q-prev" ${curIdx <= 0 ? 'disabled' : ''}>Prev</button>
              <button type="button" class="btn-secondary btn-xs" id="test-q-next" ${curIdx >= questions.length - 1 ? 'disabled' : ''}>Next</button>
            </div>
          </div>
          <h3 class="test-q-prompt">${escapeHtml(q.prompt || '')}</h3>
          ${q.subPrompt ? `<p class="test-q-sub">${escapeHtml(q.subPrompt)}</p>` : ''}
          ${body}
        </article>
      `;
    }

    panel.innerHTML = `
      <div class="test-hub-shell">
        <header class="test-hub-header">
          <div class="test-hub-title-col">
            <div class="test-hub-kicker">Multi-Skill Assessment · <span class="ltr-num">${totalCompleted}/${totalPool} (${overallPct}%)</span></div>
            <h2 class="test-hub-title">${escapeHtml(activeMeta.label)} — ${escapeHtml(activeMeta.desc)}</h2>
          </div>
          <div class="test-hub-actions">
            <button type="button" class="btn-secondary btn-xs" id="test-ai-model-btn">AI Model</button>
            <button type="button" class="btn-vox btn-xs" id="test-generate-pack-btn" ${state.generatingAi ? 'disabled' : ''}>
              ${state.generatingAi ? 'Generating AI Test…' : hasAiPack ? 'Refresh AI Deep Test' : 'AI Deep Assessment'}
            </button>
          </div>
        </header>

        <nav class="test-skills-bar" role="tablist" aria-label="Assessment skills">
          ${SKILLS.map((s) => {
            const count = (bank[s.id] || []).length;
            const sDone = (bank[s.id] || []).filter((it) => completedSet.has(it.id)).length;
            const active = s.id === activeSkill;
            return `<button type="button" class="test-skill-pill${active ? ' active' : ''}${count > 0 && sDone === count ? ' is-complete' : ''}" data-test-skill="${s.id}" role="tab" aria-selected="${active ? 'true' : 'false'}">
              <span>${escapeHtml(s.label)}</span>
              <span class="test-skill-count ltr-num">${count > 0 ? `${sDone}/${count}` : '0'}</span>
            </button>`;
          }).join('')}
        </nav>

        <div class="test-stage">${exerciseHtml}</div>
      </div>
    `;
  }

  async function generateAiDeepAssessment() {
    const b = bridge();
    const item = b?.getItem?.();
    if (!item?.id || state.generatingAi) return;
    state.generatingAi = true;
    render();
    try {
      const res = await b.apiFetch(`/api/tracks/media-hub/${encodeURIComponent(item.id)}/test/generate`, {
        method: 'POST',
        body: JSON.stringify({ force: Boolean(item.testPack), ...(b.getAiModelSelection?.() || {}) }),
      });
      if (res?.testPack) {
        item.testPack = res.testPack;
        state.questionCacheKey = '';
        b.showToast(res.fromCache ? 'AI Deep Assessment loaded from cache.' : 'AI Deep Assessment ready!');
      }
    } catch (err) {
      b.showToast(err?.message || 'Could not generate AI test.');
    } finally {
      state.generatingAi = false;
      render();
    }
  }

  function startSpeechCheck(q) {
    const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
    if (!SpeechRec) return;
    if (state.recognizing && state.recognition) {
      try { state.recognition.stop(); } catch {}
      state.recognizing = false;
      render();
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    state.recognition = rec;
    state.recognizing = true;
    render();

    rec.onresult = (event) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
      const targetWords = String(q.targetText || '').toLowerCase().split(/\s+/).map(normWord).filter(Boolean);
      const spokenWords = new Set(transcript.toLowerCase().split(/\s+/).map(normWord).filter(Boolean));
      const matched = targetWords.filter((w) => spokenWords.has(w)).length;
      const accuracy = targetWords.length > 0 ? Math.round((matched / targetWords.length) * 100) : 0;
      state.speechResultByQid[q.id] = { transcript, accuracy };
      state.recognizing = false;
      void recordQuestionOutcome(q, accuracy >= 70);
    };
    rec.onerror = () => {
      state.recognizing = false;
      bridge()?.showToast?.('Speech recognition unavailable right now — use Record Voice to compare.');
      render();
    };
    rec.onend = () => {
      state.recognizing = false;
      render();
    };
    try { rec.start(); } catch { state.recognizing = false; render(); }
  }

  function bindTestEvents() {
    const panel = document.getElementById('mode-panel-test');
    if (!panel || panel.dataset.bound === '1') return;
    panel.dataset.bound = '1';

    panel.addEventListener('click', async (e) => {
      const b = bridge();
      const item = b?.getItem?.();
      const bank = ensureBank(item);

      const skillBtn = e.target.closest('[data-test-skill]');
      if (skillBtn) {
        state.skill = skillBtn.getAttribute('data-test-skill') || 'mixed';
        render();
        return;
      }
      if (e.target.closest('#test-q-prev')) {
        state.questionIndexBySkill[state.skill] = Math.max(0, (state.questionIndexBySkill[state.skill] || 0) - 1);
        render();
        return;
      }
      if (e.target.closest('#test-q-next')) {
        const list = bank[state.skill] || [];
        state.questionIndexBySkill[state.skill] = Math.min(list.length - 1, (state.questionIndexBySkill[state.skill] || 0) + 1);
        render();
        return;
      }
      if (e.target.closest('#test-generate-pack-btn') || e.target.closest('#test-empty-gen-ai')) {
        void generateAiDeepAssessment();
        return;
      }
      if (e.target.closest('#test-ai-model-btn')) {
        b?.openAiDialog?.();
        return;
      }
      if (e.target.closest('#test-empty-open-guide')) {
        b?.openStudyGuide?.();
        return;
      }

      const playQBtn = e.target.closest('[data-test-play-q]');
      if (playQBtn) {
        const qid = playQBtn.getAttribute('data-test-play-q');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        playQuestionClip(q);
        return;
      }

      const levelBtn = e.target.closest('[data-test-listen-level]');
      if (levelBtn) {
        state.listenLevel = levelBtn.getAttribute('data-test-listen-level') || 'medium';
        render();
        return;
      }

      const mcqBtn = e.target.closest('[data-test-mcq-qid]');
      if (mcqBtn) {
        const qid = mcqBtn.getAttribute('data-test-mcq-qid');
        const val = mcqBtn.getAttribute('data-test-mcq-val');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        if (!q) return;
        state.answersByQid[qid] = val;
        await recordQuestionOutcome(q, val === q.correctAnswer);
        return;
      }

      const checkCloze = e.target.closest('[data-test-check-cloze]') || e.target.closest('[data-test-reveal-cloze]');
      if (checkCloze) {
        const reveal = Boolean(e.target.closest('[data-test-reveal-cloze]'));
        const qid = checkCloze.getAttribute('data-test-check-cloze') || checkCloze.getAttribute('data-test-reveal-cloze');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        if (!q) return;
        const inputs = Array.from(panel.querySelectorAll(`[data-cloze-qid="${CSS.escape(qid)}"]`));
        if (!state.clozeInputsByQid[qid]) state.clozeInputsByQid[qid] = {};
        let allCorrect = inputs.length > 0;
        for (const inp of inputs) {
          const expected = inp.getAttribute('data-cloze-expected') || '';
          const idx = inp.getAttribute('data-cloze-idx');
          if (reveal) {
            state.clozeInputsByQid[qid][idx] = expected;
          } else {
            state.clozeInputsByQid[qid][idx] = inp.value;
            if (normWord(inp.value) !== normWord(expected)) allCorrect = false;
          }
        }
        await recordQuestionOutcome(q, reveal ? false : allCorrect);
        return;
      }

      const placeBtn = e.target.closest('[data-test-place]');
      if (placeBtn) {
        const qid = placeBtn.getAttribute('data-test-place');
        const tokId = Number(placeBtn.getAttribute('data-tok-id'));
        const w = placeBtn.getAttribute('data-tok-w') || '';
        if (!state.grammarBuiltByQid[qid]) state.grammarBuiltByQid[qid] = [];
        state.grammarBuiltByQid[qid].push({ id: tokId, w });
        render();
        return;
      }
      const unplaceBtn = e.target.closest('[data-test-unplace]');
      if (unplaceBtn) {
        const qid = unplaceBtn.getAttribute('data-test-unplace');
        const pos = Number(unplaceBtn.getAttribute('data-pos'));
        if (Array.isArray(state.grammarBuiltByQid[qid])) {
          state.grammarBuiltByQid[qid].splice(pos, 1);
          render();
        }
        return;
      }
      const resetOrder = e.target.closest('[data-test-reset-order]');
      if (resetOrder) {
        const qid = resetOrder.getAttribute('data-test-reset-order');
        state.grammarBuiltByQid[qid] = [];
        delete state.resultsByQid[qid];
        render();
        return;
      }
      const checkOrder = e.target.closest('[data-test-check-order]');
      if (checkOrder) {
        const qid = checkOrder.getAttribute('data-test-check-order');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        if (!q) return;
        const builtStr = (state.grammarBuiltByQid[qid] || []).map((t) => normWord(t.w)).join(' ');
        const targetStr = String(q.targetText || '').trim().split(/\s+/).map(normWord).join(' ');
        await recordQuestionOutcome(q, builtStr === targetStr);
        return;
      }

      const speechBtn = e.target.closest('[data-test-speech-check]');
      if (speechBtn) {
        const qid = speechBtn.getAttribute('data-test-speech-check');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        if (q) startSpeechCheck(q);
        return;
      }
      const recBtn = e.target.closest('[data-test-rec-toggle]');
      if (recBtn) {
        b?.toggleRecording?.();
        setTimeout(render, 350);
        return;
      }
      if (e.target.closest('[data-test-rec-play]')) {
        b?.playRecording?.();
        return;
      }
      const selfPass = e.target.closest('[data-test-self-pass]');
      if (selfPass) {
        const qid = selfPass.getAttribute('data-test-self-pass');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        if (q) await recordQuestionOutcome(q, true);
        return;
      }

      const writeLocal = e.target.closest('[data-test-write-local]');
      if (writeLocal) {
        const qid = writeLocal.getAttribute('data-test-write-local');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        if (!q) return;
        const draft = String(state.answersByQid[qid] || '').trim();
        const includesPhrase = q.targetPhrase && draft.toLowerCase().includes(q.targetPhrase.toLowerCase().split(' ')[0]);
        const wordCount = draft.split(/\s+/).filter(Boolean).length;
        const pass = wordCount >= 4 && Boolean(includesPhrase || wordCount >= 6);
        state.writingFeedbackByQid[qid] = {
          ...(state.writingFeedbackByQid[qid] || {}),
          localPass: pass,
          localTitle: pass ? 'Good sentence draft!' : 'Keep refining',
          localMsg: pass
            ? `Nice ${wordCount}-word draft. Run "Evaluate with AI" for native nuance & grammar feedback.`
            : `Write a complete sentence (${wordCount} words so far) incorporating "${q.targetPhrase}".`,
        };
        if (pass) await recordQuestionOutcome(q, true);
        else render();
        return;
      }

      const writeAi = e.target.closest('[data-test-write-ai]');
      if (writeAi) {
        const qid = writeAi.getAttribute('data-test-write-ai');
        const q = (bank[state.skill] || []).find((x) => x.id === qid);
        const draft = String(state.answersByQid[qid] || '').trim();
        if (!q || !item?.id || !draft) {
          b?.showToast?.('Write a sentence first before evaluating.');
          return;
        }
        state.evaluatingWriting = true;
        render();
        try {
          const res = await b.apiFetch(`/api/tracks/media-hub/${encodeURIComponent(item.id)}/test/evaluate-writing`, {
            method: 'POST',
            body: JSON.stringify({
              targetPhrase: q.targetPhrase || q.contextSentence || 'sentence',
              userSentence: draft,
              contextSentence: q.contextSentence || '',
              ...(b.getAiModelSelection?.() || {}),
            }),
          });
          if (res?.evaluation) {
            state.writingFeedbackByQid[qid] = {
              ...(state.writingFeedbackByQid[qid] || {}),
              aiEval: res.evaluation,
            };
            await recordQuestionOutcome(q, Boolean(res.evaluation.isNatural || Number(res.evaluation.score) >= 75));
          }
        } catch (err) {
          b?.showToast?.(err?.message || 'AI evaluation failed.');
        } finally {
          state.evaluatingWriting = false;
          render();
        }
      }
    });

    panel.addEventListener('input', (e) => {
      const cloze = e.target.closest('[data-cloze-qid]');
      if (cloze) {
        const qid = cloze.getAttribute('data-cloze-qid');
        const idx = cloze.getAttribute('data-cloze-idx');
        if (!state.clozeInputsByQid[qid]) state.clozeInputsByQid[qid] = {};
        state.clozeInputsByQid[qid][idx] = cloze.value;
        return;
      }
      const write = e.target.closest('[data-write-qid]');
      if (write) {
        state.answersByQid[write.getAttribute('data-write-qid')] = write.value;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindTestEvents();
  });

  global.FlaptapStudioTestEngine = {
    render() {
      bindTestEvents();
      render();
    },
    onItemChanged() {
      state.questionCacheKey = '';
      if (document.getElementById('mode-panel-test') && !document.getElementById('mode-panel-test').hidden) {
        render();
      }
    },
    reset() {
      state.questionCacheKey = '';
      state.questionBank = null;
      state.answersByQid = {};
      state.resultsByQid = {};
      render();
    },
  };
})(window);
