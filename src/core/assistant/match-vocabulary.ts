import type { ChatContext, IntentDecision } from '../../contracts/worker/index.ts';
import { intentVocabulary } from './intent-vocabulary.ts';

type Label = keyof typeof intentVocabulary;
const phrases = new Map<string, Label>();
const words = new Set<string>();
for (const label of Object.keys(intentVocabulary) as Label[])
  for (const phrase of intentVocabulary[label]) {
    phrases.set(phrase, label);
    for (const word of phrase.split(' ')) words.add(word);
  }

// Correct one unknown long token, never drop a word or replace known vocabulary.
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1)
    return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length)
    return a.length > b.length
      ? a.slice(i + 1) === b.slice(i)
      : a.slice(i) === b.slice(i + 1);
  const substitution = a.slice(i + 1) === b.slice(i + 1);
  if (substitution)
    return true;
  return a[i] === b[i + 1] && b[i] === a[i + 1] && a.slice(i + 2) === b.slice(i + 2);
}

function nearMatch(tokens: string[]): Label | undefined {
  const unknown = tokens.filter((token) => !words.has(token));
  const word = unknown[0];
  const eligible = unknown.length === 1 && word && word.length >= 5;
  if (!eligible)
    return undefined;
  const index = tokens.indexOf(word);
  let match: Label | undefined;
  for (const candidate of words) {
    if (candidate.length < 5 || !oneTypo(word, candidate))
      continue;
    const label = phrases.get(tokens.with(index, candidate).join(' '));
    if (!label)
      continue;
    if (match && match !== label)
      return undefined;
    match = label;
  }
  return match;
}

export function matchVocabulary(
  phrase: string,
  context: ChatContext,
): { decision: IntentDecision; source: 'dictionary' | 'typo' } | undefined {
  const text = phrase.replace(/\?+$/, '').trim();
  const tokens = text
    .split(' ')
    .filter((word) => !['пожалуйста', 'плиз', 'please', 'pls'].includes(word));
  const exact = phrases.get(tokens.join(' '));
  const label = exact ?? nearMatch(tokens);
  if (!label)
    return undefined;
  const finding = context === 'finding';
  const findingOnly = label === 'fixed' || label === 'ignore' || label === 'unignore';
  if (!finding && findingOnly)
    return undefined;
  let intent: IntentDecision['intent'];
  if (label === 'followup')
    intent = finding
      ? 'check_fix'
      : 'review';
  else if (label === 'fixed')
    intent = 'check_fix';
  else
    intent = label;
  const changesMr = ['review', 'full_review', 'describe'].includes(intent);
  const unclear = !exact || phrase.includes('?') || (label === 'followup' && context === 'thread');
  return {
    source: exact
      ? 'dictionary'
      : 'typo',
    decision: { intent, mode: changesMr && unclear
      ? 'ask'
      : 'run' },
  };
}
