import { LensDefinition, LensGranularity, LensSpec } from './lens.types';

/** Bump when a built-in spec below changes in a way that should allow re-extraction. */
const CATALOG_REVISION = 1;

/** One hue per kind of item, far enough apart to tell two neighbouring phrases from each other. */
export const LENS_COLORS = [
  '#2F7BFF', '#FF7A1A', '#1FAF54', '#8A5CF6', '#FF3B6B', '#FFC21A',
  '#12B5CB', '#D63BE0', '#9CCB19', '#A5673F', '#8593A8',
];

/** Colours of the first palette, which had several near twins. Saved lenses move to the closest new one. */
const FIRST_PALETTE: Record<string, string> = {
  '#0A84FF': '#2F7BFF', '#FF9F0A': '#FF7A1A', '#30D158': '#1FAF54', '#40C8E0': '#12B5CB', '#FF375F': '#FF3B6B',
  '#FFD60A': '#FFC21A', '#7D7AFF': '#8A5CF6', '#FF6B3D': '#FF7A1A', '#66D4CF': '#12B5CB', '#AC8E68': '#A5673F',
};

export const currentColor = (color: string): string => FIRST_PALETTE[color] || color;
export const isFirstPalette = (color: string): boolean => color in FIRST_PALETTE;

function lens(
  id: string,
  name: string,
  color: string,
  description: string,
  granularity: LensGranularity,
  spec: Omit<LensSpec, 'granularity'>,
  sortOrder: number,
): LensDefinition {
  return {
    id,
    origin: 'builtin',
    customized: false,
    name,
    color,
    description,
    idea: spec.goal,
    spec: { ...spec, granularity },
    revision: `b${CATALOG_REVISION}`,
    sortOrder,
  };
}

export const BUILTIN_LENSES: LensDefinition[] = [
  lens('tech-terms', 'Tech Terms', '#2F7BFF', 'Software, AI and product language, exactly as developers say it.', 'phrase', {
    goal: 'Every technical term a developer or AI creator needs in order to talk about this subject naturally.',
    include: ['Tool, model, product and company names', 'Programming, AI, infrastructure and product nouns', 'Technical verbs and verb phrases such as ship, spin up, deploy, fine-tune', 'Acronyms and spoken abbreviations'],
    exclude: ['Everyday words with no technical sense in this line'],
    kinds: ['tool', 'concept', 'action', 'acronym', 'metric'],
  }, 1),
  lens('fillers', 'Fillers', '#8593A8', 'The small sounds and words speakers use to buy time.', 'phrase', {
    goal: 'Every filler, hesitation sound, stalling word and verbal tic. Mark every occurrence, including repeats of the same one.',
    include: ['Hesitation sounds', 'Words used to stall or hold the turn rather than to add meaning', 'Self-restarts and stuttered repeats', 'Softeners dropped in out of habit', 'Stand-alone acknowledgements that buy time'],
    exclude: ['The same words when they carry real meaning, such as a comparison or a literal direction'],
    kinds: ['hesitation', 'stall', 'restart', 'softener', 'acknowledgement'],
  }, 2),
  lens('openers', 'Openers', '#1FAF54', 'How each thought gets launched before the content begins.', 'opening', {
    goal: 'The exact words the speaker uses to launch a sentence or a new thought, before the main content starts.',
    include: ['Launch phrases that frame what comes next', 'Connectors used to start a turn', 'Attention-getting starts', 'Question starts'],
    exclude: ['Plain subject and verb starts with no reusable launch phrase'],
    kinds: ['framing', 'connector', 'attention', 'question', 'contrast'],
  }, 3),
  lens('thinking', 'Thinking', '#12B5CB', 'Reasoning out loud: hedging, weighing, concluding.', 'phrase', {
    goal: 'The language the speaker uses to think out loud: hedging, weighing options, estimating, correcting course and reaching a conclusion.',
    include: ['Hedges and degrees of certainty', 'Weighing and comparing frames', 'Self-correction and clarification', 'Conclusions and realizations'],
    exclude: ['Facts stated with no reasoning language around them'],
    kinds: ['hedge', 'weighing', 'estimate', 'correction', 'conclusion'],
  }, 4),
  lens('slang', 'Slang', '#FF3B6B', 'Casual American wording you will not find in a textbook.', 'phrase', {
    goal: 'Every piece of slang, informal American wording, internet or creator speech, and playful exaggeration.',
    include: ['Slang words and phrases', 'Informal intensifiers', 'Internet and creator speech', 'Informal exclamations and reactions'],
    exclude: ['Neutral conversational English'],
    kinds: ['slang', 'intensifier', 'internet', 'exclamation'],
  }, 5),
  lens('idioms', 'Idioms', '#FFC21A', 'Idioms and phrasal verbs whose meaning is not literal.', 'phrase', {
    goal: 'Every idiom, figurative expression and phrasal verb whose meaning goes beyond its individual words.',
    include: ['Idioms and fixed expressions', 'Phrasal verbs, kept together with their particle', 'Metaphors used as everyday language'],
    exclude: ['Literal verb and preposition combinations'],
    kinds: ['idiom', 'phrasal verb', 'metaphor', 'fixed phrase'],
  }, 6),
  lens('collocations', 'Collocations', '#8A5CF6', 'Word partners that make a sentence sound native.', 'phrase', {
    goal: 'Every natural word partnership that a non-native speaker would probably word differently.',
    include: ['Verb and noun partners', 'Adjective and noun partners', 'Adverb and adjective partners', 'Ready-made multiword chunks'],
    exclude: ['Free combinations that any learner would produce correctly'],
    kinds: ['verb + noun', 'adjective + noun', 'adverb + adjective', 'chunk'],
  }, 7),
  lens('linking', 'Linking', '#D63BE0', 'Reductions and links that shape the American accent.', 'phrase', {
    goal: 'Every short stretch where natural General American speech links, reduces, drops or changes sounds.',
    include: ['Reductions such as going to, want to, kind of, have to', 'Flap T between vowels', 'Consonant to vowel linking', 'Dropped or merged sounds', 'Weak forms of function words inside a phrase'],
    exclude: ['Single words pronounced exactly as in the dictionary'],
    kinds: ['reduction', 'flap T', 'linking', 'dropped sound', 'weak form'],
  }, 8),
  lens('opinions', 'Opinions', '#FF7A1A', 'Giving takes: praising, criticizing, recommending.', 'clause', {
    goal: 'The wording the speaker uses to review, praise, criticize, recommend, agree or disagree.',
    include: ['Praise and excitement', 'Criticism and disappointment', 'Recommendations and warnings', 'Comparisons that take a side'],
    exclude: ['Neutral description with no stance'],
    kinds: ['praise', 'criticism', 'recommendation', 'comparison'],
  }, 9),
  lens('creator-moves', 'Creator Moves', '#A5673F', 'Hooks, transitions and calls to action on camera.', 'clause', {
    goal: 'The lines a creator uses to run the video: hooking the viewer, moving between sections, addressing the audience and calling to action.',
    include: ['Hooks and teasers', 'Section transitions', 'Talking directly to the viewer', 'Demonstration narration', 'Calls to action, sponsor segues and sign-offs'],
    exclude: ['Ordinary content sentences'],
    kinds: ['hook', 'transition', 'viewer address', 'demo', 'call to action'],
  }, 10),
  lens('vocabulary', 'Vocabulary', '#9CCB19', 'Every useful word, tagged A1 to C2.', 'word', {
    goal: 'Every content word worth learning at any level from A1 to C2, in the sense used on this line.',
    include: ['Nouns, verbs, adjectives and adverbs with a clear learnable sense', 'Compound words'],
    exclude: ['Function words, numbers and personal names', 'Repeats of a word already listed with the same sense'],
    kinds: ['noun', 'verb', 'adjective', 'adverb'],
  }, 11),
];
