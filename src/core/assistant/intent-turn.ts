import type {
  ChatContext,
  ChatIntent,
  IntentDecision,
  IntentRouting,
} from '../../contracts/worker/index.ts';
import { isAnswerIntent } from '../../contracts/worker/index.ts';
import { FINDING_MARKER_RE, isMiraReply, miraRequest, SUMMARY_MARKER } from '../chatops/index.ts';
import type { IntentMemory, IntentTurn, MrDiscussion, IntentProposal } from '../ports/index.ts';
import type { HandleMrNoteDeps, IncomingMrNote } from './handle-note.ts';
import { memoryPhrase, searchIntents } from './intent-search.ts';

export function intentTurn(note: IncomingMrNote): IntentTurn | undefined {
  const { author, discussionId, noteId, projectId, mrIid, headSha } = note;
  const identified = author && discussionId && noteId && headSha;
  if (!identified)
    return undefined;
  return { author, discussionId, noteId, projectId, mrIid, headSha };
}

function findingId(discussion: MrDiscussion | undefined, bot?: string): string | undefined {
  const first = discussion?.notes[0];
  const trusted = bot && first?.author?.toLowerCase() === bot.toLowerCase();
  if (!trusted || !first)
    return undefined;
  const marker = FINDING_MARKER_RE.exec(first.body);
  return marker?.index === 0
    ? marker[1]
    : undefined;
}

function contextOf(discussion: MrDiscussion | undefined, bot?: string): ChatContext {
  if (findingId(discussion, bot))
    return 'finding';
  if (discussion?.notes[0]?.body.startsWith(SUMMARY_MARKER))
    return 'summary';
  return discussion && !discussion.individualNote
    ? 'thread'
    : 'mr';
}

export type IntentPlan =
  | { kind: 'skip' }
  | { kind: 'continue' }
  | { kind: 'notice'; key: string }
  | { kind: 'classify'; routing: IntentRouting }
  | { kind: 'known'; decision: IntentDecision; context: ChatContext }
  | { kind: 'confirmed'; intent: ChatIntent; fingerprint?: string };

function canConfirm(
  prior: IntentProposal,
  discussion: MrDiscussion | undefined,
  bot?: string,
): boolean {
  const ack = discussion?.notes.find((item) => item.id === prior.ackNoteId);
  const missingPrompt = !ack || !isMiraReply(ack.body);
  if (prior.pending && missingPrompt)
    return false;
  return !prior.fingerprint || prior.fingerprint === findingId(discussion, bot);
}

// Apply the same boundaries before local lookup and when a worker result returns.
// Questions with a trailing mention have no command text after the tag.
function requestScope(request: string) {
  const prose = request.replaceAll(/\s+/g, ' ');
  const reported =
    /(?:^|[^\p{L}])(?:например|для примера|к примеру|это (?:просто |лишь )?пример|просто пример|пример команды|цитирую|цитата|(?:он|она|они) (?:сказал[аи]?|написал[аи]?|просил[аи]?)|for example|as an example|(?:is|just) an example|sample command|i(?: am|'m) quoting|(?:he|she|they) (?:said|wrote|asked))(?!\p{L})/iu;
  const quoted = /["«»“”]|^['‘]|['’]$/u.test(request);
  const discussion = !request || request === '?' || quoted || reported.test(prose);
  if (discussion)
    return 'discussion';
  const conditional =
    /(?:^|[^\p{L}])(?:если|когда|пока|после|при условии|как только|if|unless|when|once(?! more)|until|after|provided that)(?!\p{L})/iu;
  if (conditional.test(prose))
    return 'conditional';
  const compound =
    /[;\n]|[.!?]\s+\p{L}|(?:^|[^\p{L}])(?:и|или|но|затем|потом|также|а еще|а ещё|and|or|but|then|also)(?!\p{L})/iu;
  const clauses = prose
    .replace(/^(?:пожалуйста|плиз|please|pls), */iu, '')
    .replace(/, *(?:пожалуйста|плиз|please|pls)[.!?]*$/iu, '');
  return compound.test(request) || clauses.includes(',')
    ? 'compound'
    : 'single';
}

export async function startIntent(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
  memory: IntentMemory,
  turn: IntentTurn,
): Promise<IntentPlan> {
  const prior = await memory.advance(turn, deps.now());
  if (prior === 'duplicate')
    return { kind: 'skip' };
  const request = miraRequest(note.body) ?? '';
  const positive =
    /^(?:да|ага|подтверждаю|верно|все верно|всё верно|yes|correct|confirm)[!.]*$/iu.test(request);
  const negative = /^(?:нет|отмена|неверно|ошиблась|no|cancel|wrong)[!.]*$/iu.test(request);
  if (positive || negative) {
    if (!prior)
      return { kind: 'notice', key: 'expired' };
    const feedback = /^(?:верно|неверно|ошиблась|correct|wrong)[!.]*$/iu.test(request);
    if (!prior.pending && !feedback)
      return { kind: 'continue' };
    if (!canConfirm(prior, discussion, deps.botUsername))
      return { kind: 'notice', key: 'expired' };
    if (prior.phrase)
      await memory.feedback(turn.projectId, prior, positive);
    const refusal = prior.pending && !feedback
      ? 'cancelled'
      : 'rejected';
    const outcome = positive
      ? 'accepted'
      : refusal;
    deps.onIntentFeedback?.(outcome);
    deps.logger.info('intent.feedback', {
      project_id: turn.projectId,
      intent: prior.intent,
      accepted: positive,
      outcome,
    });
    if (!positive)
      return { kind: 'notice', key: prior.pending
        ? 'cancelled'
        : 'rejected' };
    if (!prior.pending)
      return { kind: 'notice', key: prior.phrase
        ? 'learned'
        : 'thanks' };
    return {
      kind: 'confirmed',
      intent: prior.intent,
      ...(prior.fingerprint && { fingerprint: prior.fingerprint }),
    };
  }
  return lookupIntent(
    turn.projectId,
    contextOf(discussion, deps.botUsername),
    request,
    deps,
    memory,
  );
}

async function lookupIntent(
  projectId: string,
  context: ChatContext,
  request: string,
  deps: HandleMrNoteDeps,
  memory: IntentMemory,
): Promise<IntentPlan> {
  const scope = requestScope(request);
  if (scope === 'discussion')
    return { kind: 'continue' };
  const phrase = scope === 'single'
    ? memoryPhrase(request)
    : undefined;
  const rows = await memory.examples(projectId, context);
  const { hit, local, disputed, examples } = searchIntents(phrase, rows, context);
  const source = hit
    ? 'project'
    : (local?.source ?? 'classifier');
  deps.onIntentRoute?.(source);
  deps.logger.info('intent.lookup', {
    project_id: projectId,
    context,
    hit: !!hit,
    disputed,
    source,
  });
  if (hit)
    return { kind: 'known', decision: { intent: hit, mode: 'run' }, context };
  if (local)
    return { kind: 'known', decision: local.decision, context };
  return { kind: 'classify', routing: { context, examples } };
}

async function writeGuard(
  request: string,
  phrase: string | undefined,
  context: ChatContext,
  memory: IntentMemory,
  projectId: string,
  intent: ChatIntent,
) {
  const negative =
    /(?:^|[^\p{L}])(?:не|нет|без|отмени|никогда|если|как|зачем|почему|no|not|never|without|don['’]t|avoid|why|how|if|instead)(?!\p{L})/iu;
  if (negative.test(request))
    return 'decline';
  const unclear = !phrase || context === 'finding' || request.includes('?');
  if (unclear)
    return 'ask';
  // Never promote unrelated chat to a write, even after a bad positive label.
  const edit =
    /^(?:причеши|приведи|перепиши|обнови|поправь|оформи|улучши|rewrite|polish|update|improve|edit) .*(?:шапк|описани|description)/iu;
  const review =
    /^(?:посмотри|глянь|проверь|пересмотри|пройдись|запусти|сделай|проведи|review|check|take another look|recheck)(?: |$)/iu;
  const scope = /(?:весь|цел[иы]|полно|с нуля|full|entire|from scratch)/iu;
  if (intent === 'full_review' && !scope.test(phrase))
    return 'ask';
  if (intent === 'review' && /(?:фикс|исправлен|правку|строк|patch|fix|line)/iu.test(phrase))
    return 'ask';
  const verb = intent === 'describe'
    ? edit
    : review;
  if (!verb.test(phrase))
    return 'ask';
  const rows = await memory.examples(projectId, context);
  const { hit, disputed } = searchIntents(phrase, rows);
  return disputed || (hit && hit !== intent)
    ? 'ask'
    : 'run';
}

/** The worker may suggest a verb, but never chooses an object or confirms a write. */
export async function proposeIntent(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
  context: ChatContext,
  decision: IntentDecision,
  ackNoteId: number,
): Promise<IntentPlan> {
  const { intent, mode } = decision;
  const turn = intentTurn(note);
  if (!turn || !deps.intentMemory)
    return { kind: 'notice', key: 'expired' };
  const mute = intent === 'ignore' || intent === 'unignore';
  const fingerprint = mute
    ? findingId(discussion, deps.botUsername)
    : undefined;
  if (mute && !fingerprint)
    return { kind: 'notice', key: 'findingOnly' };
  const request = miraRequest(note.body) ?? '';
  const scope = requestScope(request);
  const blocked = ['discussion', 'conditional'].includes(scope);
  if (blocked && !isAnswerIntent(intent))
    return { kind: 'notice', key: 'clarify' };
  const phrase = scope === 'single'
    ? memoryPhrase(request)
    : undefined;
  const write = ['describe', 'review', 'full_review'].includes(intent);
  const guard = write
    ? await writeGuard(request, phrase, context, deps.intentMemory, turn.projectId, intent)
    : 'run';
  if (guard === 'decline')
    return { kind: 'notice', key: 'clarify' };
  const pending = !isAnswerIntent(intent) && (mute || mode === 'ask' || guard === 'ask');
  const saved = await deps.intentMemory.propose(
    turn,
    {
      context,
      intent,
      pending,
      ackNoteId,
      ...(phrase && { phrase }),
      ...(fingerprint && { fingerprint }),
    },
    new Date(deps.now().getTime() + 600_000),
  );
  if (!saved)
    return { kind: 'notice', key: 'expired' };
  deps.logger.info('intent.decision', { project_id: turn.projectId, intent, pending, context });
  if (pending)
    return { kind: 'notice', key: `ask.${intent}` };
  return { kind: 'confirmed', intent };
}
