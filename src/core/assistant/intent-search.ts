import type { ChatContext, ChatIntent, IntentRouting } from '../../contracts/worker/index.ts';
import type { IntentExample } from '../ports/index.ts';
import { matchVocabulary } from './match-vocabulary.ts';

/** Only short prose is eligible for cross-discussion reuse. No snippets, handles or links. */
export function memoryPhrase(request: string): string | undefined {
  const plain = request.trim().replace(/\.$/, '');
  const safe = plain.length <= 120 && /^\p{L}[\p{L} ,!?-]*$/u.test(plain);
  if (!safe)
    return undefined;
  const phrase = plain
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replaceAll(/[,!]+/g, ' ')
    .replaceAll(/ +/g, ' ')
    .trim();
  const words = phrase.split(' ');
  const sensitive =
    /(?:парол|секрет|токен|ключ|password|secret|token|credential|bearer|api.?key)/iu;
  const excluded =
    words.length > 14 || words.some((word) => word.length > 20) || sensitive.test(phrase);
  if (excluded)
    return undefined;
  if (
    /^(?:да|нет|yes|no|еще раз|давай|снова|again|do it|это|так|теперь|давай еще раз)\??$/u.test(
      phrase,
    )
  )
    return undefined;
  return phrase || undefined;
}

// Sparse bilingual concepts keep unknown project vocabulary and word order intact.
const groups = [
  ['глянь', 'посмотри', 'посмотришь', 'глянешь', 'проверь', 'проверишь', 'check', 'look'],
  ['ревью', 'ревьюшку', 'ревьюшечку', 'review'],
  ['снова', 'заново', 'повторно', 'again'],
  ['целиком', 'полностью', 'полный', 'полное', 'full', 'entire'],
  ['mr', 'мр', 'мержреквест'],
  ['описание', 'шапку', 'description'],
  ['причеши', 'улучши', 'оформи', 'перепиши', 'обнови', 'rewrite', 'improve'],
  ['пайплайн', 'пайплайном', 'пайплайна', 'pipeline', 'ci', 'сборка', 'сборкой'],
  ['исправление', 'правку', 'фикс', 'fix', 'patch'],
  ['почему', 'зачем', 'why'],
  ['упало', 'сломалось', 'упал', 'failed'],
];
const concepts = new Map(
  groups.flatMap((group) => group.map((word) => [word, group[0]!] as const)),
);

function features(phrase: string): string[] {
  return phrase
    .replaceAll('еще раз', 'снова')
    .replaceAll(/\?+/g, ' ?')
    .split(' ')
    .filter((word) => word && !['пожалуйста', 'please', 'плиз', 'pls'].includes(word))
    .map((word) => concepts.get(word) ?? word);
}

function similarity(query: string[], candidate: string[]): number {
  const left = new Set(query);
  const right = new Set(candidate);
  const overlap = [...left].filter((word) => right.has(word)).length;
  return overlap / Math.sqrt(left.size * right.size || 1);
}

/** Prefer project feedback. Rank examples for the model only on a local miss. */
export function searchIntents(
  phrase: string | undefined,
  rows: IntentExample[],
  context?: ChatContext,
): {
  hit?: ChatIntent;
  local?: ReturnType<typeof matchVocabulary>;
  disputed: boolean;
  examples: IntentRouting['examples'];
} {
  const query = features(phrase ?? '');
  const candidates = rows.map((row) => {
    const words = features(row.phrase);
    return { row, key: words.join(' '), words };
  });
  const conflicts = new Set<string>();
  const labels = new Map<string, ChatIntent>();
  for (const { row, key } of candidates) {
    const previous = labels.get(key);
    const mismatch = previous && previous !== row.intent;
    if (row.rejected || mismatch)
      conflicts.add(key);
    if (row.confirmed)
      labels.set(key, row.intent);
  }
  const disputed = conflicts.has(query.join(' '));
  const hit = query.length > 0
    ? labels.get(query.join(' '))
    : undefined;
  if (hit && !disputed)
    return { hit, disputed, examples: [] };
  const local = !disputed && context && phrase && matchVocabulary(phrase, context);
  if (local)
    return { local, disputed, examples: [] };
  const examples = candidates
    .filter(({ row, key }) => row.confirmed > 0 && !conflicts.has(key))
    .map(({ row, words }) => ({ row, score: similarity(query, words) }))
    .sort((a, b) => b.score - a.score || b.row.confirmed - a.row.confirmed)
    .slice(0, 8)
    .map(({ row }) => ({ phrase: row.phrase, intent: row.intent }));
  return { disputed, examples };
}
