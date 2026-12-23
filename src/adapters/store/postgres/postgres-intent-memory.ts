import { createHash } from 'node:crypto';

import { CHAT_INTENTS, type ChatContext } from '../../../contracts/worker/index.ts';
import type {
  IntentExample,
  IntentMemory,
  IntentProposal,
  IntentTurn,
} from '../../../core/ports/index.ts';
import type { PgPoolLike } from './types.ts';

function key(turn: IntentTurn) {
  const author = createHash('sha256').update(turn.author.toLowerCase()).digest('hex');
  return [turn.projectId, turn.mrIid, turn.discussionId, author, turn.headSha, turn.noteId];
}

/** One atomic cursor per participant. Advancing again invalidates the returned proposal. */
export class PostgresIntentMemory implements IntentMemory {
  readonly #pool: PgPoolLike;
  constructor(pool: PgPoolLike) {
    this.#pool = pool;
  }

  async advance(turn: IntentTurn, now: Date) {
    const { rows } = await this.#pool.query<{ proposal: IntentProposal | null }>(
      `WITH expired AS (
        DELETE FROM chat_intent_turn WHERE expires_at < $7::timestamptz - interval '1 day'
          AND (project_id, mr_iid, discussion_id, author_key) <> ($1,$2,$3,$4)
      )
      INSERT INTO chat_intent_turn AS t
        (project_id, mr_iid, discussion_id, author_key, head_sha, last_note, expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (project_id, mr_iid, discussion_id, author_key) DO UPDATE SET
        proposal = CASE WHEN t.proposed_for = t.last_note AND t.expires_at > $7
          AND t.head_sha = $5 AND (t.proposal->>'ackNoteId')::bigint < $6 THEN t.proposal END,
        proposed_for = NULL, last_note = $6, head_sha = $5, expires_at = $7
      WHERE t.last_note < $6
      RETURNING proposal`,
      [...key(turn), now],
    );
    if (!rows[0])
      return 'duplicate' as const;
    return rows[0].proposal ?? undefined;
  }

  async propose(turn: IntentTurn, proposal: IntentProposal, expires: Date) {
    const result = await this.#pool.query(
      `UPDATE chat_intent_turn SET proposal = $7::jsonb, proposed_for = $6, expires_at = $8
       WHERE project_id=$1 AND mr_iid=$2 AND discussion_id=$3 AND author_key=$4
         AND head_sha=$5 AND last_note=$6 AND proposed_for IS NULL RETURNING last_note`,
      [...key(turn), JSON.stringify(proposal), expires],
    );
    return result.rows.length === 1;
  }

  async examples(projectId: string, context: ChatContext) {
    const { rows } = await this.#pool.query<IntentExample>(
      `SELECT phrase, intent, confirmed, rejected FROM chat_intent_example
       WHERE project_id=$1 AND context=$2 ORDER BY updated_at DESC LIMIT 500`,
      [projectId, context],
    );
    return rows.filter((row) => CHAT_INTENTS.includes(row.intent));
  }

  async feedback(projectId: string, proposal: IntentProposal, accepted: boolean) {
    if (!proposal.phrase)
      return;
    await this.#pool.query(
      `INSERT INTO chat_intent_example AS e (project_id, context, phrase, intent, confirmed, rejected)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (project_id, context, phrase, intent) DO UPDATE SET
         confirmed=e.confirmed+excluded.confirmed, rejected=e.rejected+excluded.rejected,
         updated_at=now()`,
      [
        projectId,
        proposal.context,
        proposal.phrase,
        proposal.intent,
        Number(accepted),
        Number(!accepted),
      ],
    );
  }
}
