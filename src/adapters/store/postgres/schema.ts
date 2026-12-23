/** Postgres DDL and migration runner for the durable state store. */
import type { PgPoolLike } from './types.ts';

const MR_REVIEW_DDL = `
CREATE TABLE IF NOT EXISTS mr_review (
  project_id text NOT NULL,
  mr_iid integer NOT NULL,
  head_sha text NOT NULL,
  prompt_version text NOT NULL,
  partition_version text NOT NULL,
  verdict text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (project_id, mr_iid, head_sha, prompt_version, partition_version)
)`;

const FINDING_RECORD_DDL = `
CREATE TABLE IF NOT EXISTS finding_record (
  project_id text NOT NULL,
  mr_iid integer NOT NULL,
  head_sha text NOT NULL,
  prompt_version text NOT NULL,
  partition_version text NOT NULL,
  fingerprint text NOT NULL,
  severity text NOT NULL,
  category text NOT NULL,
  file_path text NOT NULL,
  message text NOT NULL,
  line_start integer,
  line_end integer,
  PRIMARY KEY (
    project_id,
    mr_iid,
    head_sha,
    prompt_version,
    partition_version,
    fingerprint
  )
)`;

const MR_IGNORE_DDL = `
CREATE TABLE IF NOT EXISTS mr_ignore (
  project_id text NOT NULL,
  mr_iid integer NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (project_id, mr_iid, fingerprint)
)`;

const WORKER_COMMAND_DDL = `
CREATE TABLE IF NOT EXISTS worker_command (
  command_id text PRIMARY KEY,
  kind text NOT NULL,
  project_id text NOT NULL,
  mr_iid integer NOT NULL,
  head_sha text NOT NULL,
  attempt integer NOT NULL,
  status text NOT NULL,
  command jsonb NOT NULL,
  meta jsonb NOT NULL,
  deadline_at timestamptz NOT NULL,
  due_at timestamptz,
  last_failure jsonb,
  shadow_inline jsonb,
  shadow_worker jsonb,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
)`;

const WORKER_COMMAND_DUE_INDEX = `
CREATE INDEX IF NOT EXISTS worker_command_due ON worker_command (status, due_at)`;

const WORKER_COMMAND_DEADLINE_INDEX = `
CREATE INDEX IF NOT EXISTS worker_command_deadline ON worker_command (status, deadline_at)`;

const CI_WATCH_DDL = `
CREATE TABLE IF NOT EXISTS mr_ci_watch (
  project_id text NOT NULL,
  mr_iid integer NOT NULL,
  kind text NOT NULL,
  head_sha text NOT NULL,
  watch jsonb NOT NULL,
  due_at timestamptz NOT NULL,
  lease uuid,
  leased_until timestamptz,
  notified boolean NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, mr_iid, kind)
)`;

const INTENT_EXAMPLES_DDL = `
CREATE TABLE IF NOT EXISTS chat_intent_example (
  project_id text NOT NULL,
  context text NOT NULL,
  phrase varchar(120) NOT NULL,
  intent text NOT NULL,
  confirmed integer NOT NULL DEFAULT 0,
  rejected integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, context, phrase, intent)
)`;

const INTENT_TURN_DDL = `
CREATE TABLE IF NOT EXISTS chat_intent_turn (
  project_id text NOT NULL,
  mr_iid integer NOT NULL,
  discussion_id text NOT NULL,
  author_key text NOT NULL,
  head_sha text NOT NULL,
  last_note bigint NOT NULL,
  proposed_for bigint,
  proposal jsonb,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (project_id, mr_iid, discussion_id, author_key)
)`;

/** Apply idempotent schema migrations via `pool`. */
export async function migratePostgres(pool: PgPoolLike): Promise<void> {
  await pool.query(MR_REVIEW_DDL);
  await pool.query(FINDING_RECORD_DDL);
  await pool.query(MR_IGNORE_DDL);
  await pool.query(WORKER_COMMAND_DDL);
  await pool.query(WORKER_COMMAND_DUE_INDEX);
  await pool.query(WORKER_COMMAND_DEADLINE_INDEX);
  await pool.query(CI_WATCH_DDL);
  await pool.query('CREATE INDEX IF NOT EXISTS mr_ci_watch_due ON mr_ci_watch (due_at)');
  // typed-delivery was removed (core cleanup Phase 3); drop its leftover table idempotently.
  await pool.query('DROP INDEX IF EXISTS typed_delivery_one_pending_auto');
  await pool.query('DROP TABLE IF EXISTS typed_delivery_request');
  await pool.query(INTENT_EXAMPLES_DDL);
  await pool.query(INTENT_TURN_DDL);
  await pool.query(
    'CREATE INDEX IF NOT EXISTS chat_intent_turn_expiry ON chat_intent_turn (expires_at)',
  );
}
