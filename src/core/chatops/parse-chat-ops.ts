/**
 * Pure parser for `@mira` ChatOps commands in MR note bodies (docs/04-architecture/triggers.md).
 *
 * Explicit shortcuts take precedence over learned or model-selected intents.
 * Review and rewrite-description accept a small set of natural-language aliases.
 */
import { miraRequest } from './mira-request.ts';
import type { ChatOpsCommand } from './types.ts';

/**
 * Imperative / “do it again” phrasing around review/ревью.
 * Lone questions like «что такое ревью» must not match.
 */
const REVIEW_REQUEST =
  /^(?:давай|сделай|запусти|проведи|повтори|хочу|надо|нужно|пожалуйста|please|need|run|start|новое|ещё|еще)$/u;
const REVIEW_MODIFIER =
  /^(?:новое|полное|повторное|ещё|еще|раз|пожалуйста|сделай|проведи|запусти|run|a|new|full|another|code)$/u;

/** Rewrite-the-MR-description intent: verb + description/MR message. */
const REWRITE_DESCRIPTION =
  /^(?:(?:пожалуйста|please)[,\s]+)?(?:улучши|перепиши|обнови|поправь|отредактируй|напиши|rewrite|improve|update|edit)[,\s].{0,80}(?:описани|description|(?:mr|мр|merge[ -]?request).{0,24}сообщен|сообщен.{0,24}(?:mr|мр|merge[ -]?request))/iu;

/**
 * Parse the first `@mira` command in a note body. A bare mention with no
 * other command asks for `help`. Returns `undefined` when no command is found.
 */
export function parseChatOps(noteBody: string): ChatOpsCommand | undefined {
  const request = miraRequest(noteBody);
  if (request === undefined)
    return undefined;
  return parseRequestCommand(request);
}

/** The router also needs the same visible text for non-command chat. */
export function parseRequestCommand(afterMention: string): ChatOpsCommand | undefined {
  if (afterMention.length === 0)
    return { kind: 'help' };

  const tokens = afterMention.split(/\s+/);
  const lowered = tokens.map((token) => token.toLowerCase());
  const first = lowered[0];

  if (first === undefined)
    return undefined;

  if (first === 'ignore')
    return parseFingerprintCommand('ignore', tokens);

  if (first === 'unignore')
    return parseFingerprintCommand('unignore', tokens);

  // Do not mistake a question or a refusal for an imperative shortcut.
  const scheduledRequest = /^review\s+when\s+ready\?(?:\r?\n|$)/iu.test(afterMention);
  const question = afterMention.includes('?') && !scheduledRequest;
  const negated = /(?:^|\s)(?:не|нет|not|never|don't|no)(?:\s|[,.!]|$)/iu.test(afterMention);
  if (question || negated)
    return undefined;

  if (tokens.length === 1) {
    const keyword = stripTokenPunctuation(first);

    if (keyword === 'help')
      return { kind: 'help' };

    if (keyword === 'status')
      return { kind: 'status' };

    if (keyword === 'describe')
      return { kind: 'rewrite-description' };
  }

  if (scheduledRequest || isReviewCommand(first, lowered))
    return {
      kind: 'review',
      full: lowered.some((word) => ['--full', 'full', 'полное', 'целиком'].includes(word)),
    };

  if (REWRITE_DESCRIPTION.test(afterMention))
    return { kind: 'rewrite-description' };

  return undefined;
}

function isReviewCommand(first: string, lowered: string[]): boolean {
  const normalizedFirst = stripTokenPunctuation(first);

  const words = lowered.map(stripTokenPunctuation).filter((word) => word !== '--full');
  const verb = words.findIndex((word) => word === 'review' || word === 'ревью');
  if (verb < 0)
    return false;
  const direct = verb === 0 || REVIEW_REQUEST.test(normalizedFirst);
  const modifiers = words.slice(1, verb).every((word) => REVIEW_MODIFIER.test(word));
  const tail = words
    .slice(verb + 1)
    .every((word) =>
      /^(?:again|please|full|заново|снова|целиком|еще|ещё|раз|пожалуйста)$/u.test(word),
    );
  return direct && modifiers && tail;
}

function stripTokenPunctuation(token: string): string {
  return token.replaceAll(/^[^\p{L}\p{N}-]+|[^\p{L}\p{N}-]+$/gu, '');
}

function parseFingerprintCommand(
  kind: 'ignore' | 'unignore',
  tokens: string[],
): ChatOpsCommand | undefined {
  if (tokens.length !== 2)
    return undefined;

  const fingerprint = tokens[1] ?? '';
  if (!/^[a-f0-9]+$/i.test(fingerprint))
    return undefined;

  return { kind, fingerprint };
}
