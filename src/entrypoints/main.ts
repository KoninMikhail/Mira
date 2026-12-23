import path from 'node:path';

import { ensureI18n, I18nTranslator, localesDir } from '../adapters/i18n/index.ts';
import {
  FilePolicyHarnessEditor,
  OperatorHarnessError,
} from '../adapters/operator/policy-harness.ts';
import { GitLabPublisher } from '../adapters/publisher/gitlab/index.ts';
import { LogPublisher } from '../adapters/publisher/log/index.ts';
import type { PendingDedup, RabbitConnectionLike } from '../adapters/queue/rabbit/index.ts';
import { MemoryPendingDedup, PgPendingDedup, RabbitQueue } from '../adapters/queue/rabbit/index.ts';
import type { PgPoolLike } from '../adapters/store/postgres/index.ts';
import {
  migratePostgres,
  PostgresCiWatch,
  PostgresIntentMemory,
  PostgresStateStore,
} from '../adapters/store/postgres/index.ts';
import { PostgresReviewStatusQuery } from '../adapters/store/postgres/operator-query.ts';
import { PilotAnalytics } from '../adapters/store/postgres/pilot-analytics.ts';
import { SqliteStateStore } from '../adapters/store/sqlite/index.ts';
import { SqliteReviewStatusQuery } from '../adapters/store/sqlite/operator-query.ts';
import type { MrDiffRefs } from '../adapters/vcs/gitlab/index.ts';
import {
  GitLabCiReader,
  GitLabClient,
  GitLabHookAdmin,
  GitLabReader,
  GitLabWriter,
} from '../adapters/vcs/gitlab/index.ts';
import { readAnalyticsConfig } from '../config/analytics.ts';
import { readExecutionSettings } from '../config/execution.ts';
import {
  applyEnvFileIfPresent,
  loadConfig,
  loadPolicyConfigFile,
  readAutoWebhookSettings,
  SecretRuntime,
  type PolicyConfig,
  type ProjectPolicy,
} from '../config/index.ts';
/**
 * Composition root for the MVP single-image service. Reads `ROLE` and wires
 * concrete adapters (GitLab read, SQLite or Postgres store, RabbitMQ queue,
 * dry-run log publisher). Reviews and notes are dispatched to the worker.
 *
 * Roles (docs/05-operations/deployment.md §3):
 *
 * - `api` — webhook, admin, note dispatch, optional hook reconcile.
 * - `orchestrator` — review dispatch, results, sweeper. `ROLE` is required. One process runs one
 *   role.
 *
 * This is glue: no business logic lives here. Live runs still require the bot's
 * repo access (🔑P2).
 */
import type { Finding } from '../contracts/worker/index.ts';
import {
  handleIntentResult,
  handleMrNote,
  type HandleMrNoteDeps,
} from '../core/assistant/index.ts';
import {
  createAssistantDispatch,
  createReviewDispatch,
  DEFAULT_DEADLINE_MS,
} from '../core/dispatch/index.ts';
import type { JobKey, ReviewJob } from '../core/domain/index.ts';
import { MembershipCache, runHookReconciler } from '../core/onboarding/index.ts';
import type { PolicyHarnessEditor } from '../core/operator/editor.ts';
import { LivePolicySource } from '../core/operator/editor.ts';
import {
  createResultHandler,
  createQueuedReview,
  runCommandSweeper,
  runResultConsumer,
  runWorker,
} from '../core/orchestrator/index.ts';
import { defaultProjectPolicy, resolvePolicy } from '../core/policy/index.ts';
import type {
  IgnoreStore,
  InlinePosition,
  Publisher,
  Queue,
  StateStore,
  Translator,
} from '../core/ports/index.ts';
import type { Logger } from '../observability/index.ts';
import { createLogger, createMetricRegistry, METRIC_NAMES } from '../observability/index.ts';
import { isPresent } from '../shared/lib/guards/index.ts';
import { webhookFacts } from './api/analytics/webhook-facts.ts';
import { createOperatorMcpHandler } from './api/create-operator-mcp-handler.ts';
import type { NoteWebhookEvent } from './api/index.ts';
import { runApiServer } from './api/index.ts';
import { type Role, parseRole } from './role.ts';
import { runCiWatches } from './run-ci-watches.ts';
import { openWorkerBridge } from './worker-bridge.ts';

const REVIEW_KEY_VERSION = 'review.v5';
const PARTITION_VERSION = 'single.v1';
const DEFAULT_CONCURRENCY = 1;
const DEFAULT_DB_PATH = 'mira.db';
const DEFAULT_HEALTH_PORT = 8080;

/**
 * Queue surface the composition root relies on: the {@link Queue} port plus the
 * blocking pull used by the worker, a sync `close`, and an optional async
 * `quit` (broker teardown). `RabbitQueue` satisfies it.
 */
type AppQueue = Queue & {
  take(signal?: AbortSignal): Promise<ReviewJob | undefined>;
  close(): void;
  quit?(): Promise<unknown>;
};

/** State store surface: persistence + ignore list, with optional `close`. */
type AppStore = StateStore & IgnoreStore & { close?(): void };

function loadPolicy(logger: {
  warn(msg: string, fields?: Record<string, unknown>): void;
}): PolicyConfig {
  const path = process.env['MIRA_POLICY_CONFIG'];

  if (path?.trim())
    return loadPolicyConfigFile(path);

  logger.warn('policy.config.missing', {
    detail: 'MIRA_POLICY_CONFIG not set; using built-in defaults',
  });

  return {
    defaults: defaultProjectPolicy,
    projects: {},
  };
}

async function main(): Promise<void> {
  const envPath = envFilePath();
  const loadedEnv = applyEnvFileIfPresent(envPath);
  const role: Role = parseRole(process.env['ROLE']);
  const config = loadConfig();
  const analyticsConfig = readAnalyticsConfig();
  const logger = createLogger({ base: { service: 'mira', role } });

  if (loadedEnv)
    logger.info('env.file.loaded', { path: envPath });

  ensureI18n();
  const translator = new I18nTranslator();

  logger.info('i18n.locales', { dir: localesDir() });

  const metrics = createMetricRegistry();
  const livePolicy = new LivePolicySource(loadPolicy(logger));
  const policyFor = (projectId: string): ProjectPolicy =>
    resolvePolicy(livePolicy.current(), projectId);
  const editor = createHarnessEditor(livePolicy);

  const gitlabClient = new GitLabClient(config.gitlab);
  const reader = new GitLabReader(gitlabClient);
  const writer = new GitLabWriter(gitlabClient);
  const secrets = new SecretRuntime({
    config,
    envFilePath: envPath,
    hooks: {
      onGitlabToken: (token) => gitlabClient.setToken(token),
    },
  });
  const store = await createStore(logger);
  const execution = readExecutionSettings();
  const executionEnvSet = (process.env['MIRA_EXECUTION'] ?? '').trim() !== '';
  if (executionEnvSet)
    logger.warn('execution.env_deprecated', { variable: 'MIRA_EXECUTION' });
  if (storeMode() !== 'postgres')
    throw new Error(`ROLE=${role} requires MIRA_STORE=postgres (worker command ledger)`);
  const botUsername = await resolveBotUsername(reader, logger);
  const pool = await createPgPool(databaseUrl());
  await migratePostgres(pool);
  const pilot = analyticsConfig
    ? new PilotAnalytics(pool, analyticsConfig.projects)
    : undefined;
  await pilot?.initialize();
  const queue = await createQueue(logger, pilot);
  const publisher = createPublisher({
    ...(pilot && { pilot }),
    store,
    writer,
    logger,
    reader,
    policyFor,
    translator,
    botUsername,
  });
  const publishReplies = (process.env['MIRA_PUBLISHER'] ?? 'log').trim().toLowerCase() === 'gitlab';

  const watches = new PostgresCiWatch(pool);
  const ciReader = new GitLabCiReader(gitlabClient);
  const clock = { now: () => new Date() };
  const bridge = await openWorkerBridge({
    settings: execution,
    rabbitUrl: requiredRabbitUrl(),
    prefix: process.env['MIRA_QUEUE_PREFIX']?.trim() || 'mira',
    pool,
    reader,
    gitlabBaseUrl: config.gitlab.baseUrl,
    policyConfigPath: process.env['MIRA_POLICY_CONFIG']?.trim() || undefined,
    clock,
    logger,
  });

  const controller = new AbortController();
  installShutdown(controller, queue, logger);

  const tasks: Array<Promise<void>> = [];
  const statusQuery = await createStatusQuery();
  const chat: HandleMrNoteDeps = {
    enqueueReview: (job) => queue.enqueue(job),
    ignoreStore: store,
    reviewStatus: statusQuery,
    commandLedger: bridge.ledger,
    intentMemory: new PostgresIntentMemory(pool),
    onIntentRoute: (source) => metrics.counter(METRIC_NAMES.intentRoutesTotal, { source }).inc(),
    onIntentFeedback: (outcome) =>
      metrics.counter(METRIC_NAMES.intentFeedbackTotal, { outcome }).inc(),
    ciReader,
    writer,
    resolvePolicy: policyFor,
    resolveModel: (projectId, policy) => bridge.selectRoute(projectId, policy).model,
    translator,
    publishReplies,
    logger,
    now: clock.now,
    ...(botUsername && { botUsername }),
    assistantDispatch: createAssistantDispatch({ dispatcher: bridge.dispatcher, logger, clock }),
  };

  if (role === 'api') {
    logger.info('api.start', { port: healthPort() });

    const autoWebhook = readAutoWebhookSettings(process.env, config.gitlab.webhookSecret);
    const membership = new MembershipCache();

    if (autoWebhook) {
      logger.info('hooks.reconcile.start', {
        url: autoWebhook.hookUrl,
        interval_ms: autoWebhook.intervalMs,
      });
      tasks.push(
        runHookReconciler({
          admin: new GitLabHookAdmin(gitlabClient),
          spec: { url: autoWebhook.hookUrl, token: config.gitlab.webhookSecret },
          membership,
          state: { synced: new Set<number>() },
          logger,
          intervalMs: autoWebhook.intervalMs,
          signal: controller.signal,
        }),
      );
    }

    tasks.push(
      runApiServer({
        port: healthPort(),
        signal: controller.signal,
        secret: config.gitlab.webhookSecret,
        ...(pilot
          && analyticsConfig && {
            analytics: { ...analyticsConfig, rows: pilot.rows.bind(pilot) },
            onPilotWebhook: async (event, payload, eligible) => {
              if (event.kind !== 'pipeline' && pilot.projects.includes(event.projectId))
                await pilot.record(
                  event.projectId,
                  event.mrIid,
                  webhookFacts(event, payload, eligible, botUsername, clock.now()),
                );
            },
          }),
        policyFor,
        onReadiness: (event) => watches.wake(event.projectId, event.mrIid, event.headSha),
        enqueue: (job: ReviewJob) => {
          void queue.enqueue(job);
        },
        onNote: (note: NoteWebhookEvent) => {
          void handleMrNote(note, chat).catch(() => {
            logger.error('chatops.note.failed', { project_id: note.projectId, mr_iid: note.mrIid });
          });
        },
        ...(autoWebhook
          ? { isMember: (projectId: string) => membership.isMember(projectId) }
          : {}),
        now: () => new Date(),
        logger,
        secrets,
        adminToken: process.env['MIRA_ADMIN_TOKEN'] ?? '',
        operatorMcp: createOperatorMcpHandler({
          adminToken: process.env['MIRA_ADMIN_TOKEN'] ?? '',
          deps: {
            status: statusQuery,
            editor,
            livePolicy,
            secrets: () => secrets.status(),
          },
        }),
      }),
    );
  }

  if (role === 'orchestrator') {
    logger.info('worker.start', { concurrency: concurrency() });

    const pipelineDeps = {
      resolvePolicy: policyFor,
      publisher,
      store,
      logger,
      clock,
      translator,
      promptVersion: REVIEW_KEY_VERSION,
      partitionVersion: PARTITION_VERSION,
      ciReader,
      watches,
      writer,
      publishReplies,
      dispatch: createReviewDispatch({ dispatcher: bridge.dispatcher }),
      hooks: {
        onReviewStart: () => metrics.counter(METRIC_NAMES.reviewsTotal).inc(),
      },
    };
    const handle = createQueuedReview(pipelineDeps);
    tasks.push(runCiWatches(pipelineDeps, controller.signal));

    tasks.push(
      runWorker({
        queue,
        handler: handle,
        concurrency: concurrency(),
        signal: controller.signal,
        logger: { error: (msg) => logger.error('worker.error', { error: msg }) },
      }),
    );

    const resultHandler = createResultHandler({
      onIntent: (record, output) => handleIntentResult(record, output, chat),
      ...(publishReplies && { watches }),
      ciReader,
      ledger: bridge.ledger,
      reader,
      publisher,
      store,
      writer,
      publishReplies,
      translator,
      resolvePolicy: policyFor,
      clock,
      logger,
    });
    tasks.push(
      runResultConsumer({
        source: bridge.results,
        handler: resultHandler,
        signal: controller.signal,
        logger,
      }),
    );
    tasks.push(
      runCommandSweeper({
        ledger: bridge.ledger,
        bus: bridge.bus,
        handler: resultHandler,
        clock,
        deadlineMs: DEFAULT_DEADLINE_MS,
        graceMs: execution.graceMs,
        batch: 50,
        logger,
        intervalMs: execution.sweepMs,
        signal: controller.signal,
      }),
    );
  }

  try {
    await Promise.all(tasks);
  } finally {
    await bridge.close();
  }

  store.close?.();

  if (queue.quit)
    await queue.quit();

  logger.info('shutdown.complete');
}

function requiredRabbitUrl(): string {
  const url = process.env['RABBIT_URL']?.trim();
  if (!isPresent(url) || url.length === 0)
    throw new Error('MIRA_QUEUE=rabbit requires RABBIT_URL');
  return url;
}

/**
 * Choose the publisher by `MIRA_PUBLISHER` (default `log` = dry-run). `gitlab`
 * publishes real, idempotent reviews under the bot account — keep it off until
 * the bot has write access to pilot repos (🔑P2).
 */
function createPublisher(options: {
  pilot?: PilotAnalytics;
  store: IgnoreStore;
  writer: GitLabWriter;
  logger: Logger;
  reader: GitLabReader;
  policyFor: (projectId: string) => ProjectPolicy;
  translator: Translator;
  botUsername: string | undefined;
}): Publisher {
  const { store, writer, logger, reader, policyFor, translator, botUsername } = options;
  const mode = (process.env['MIRA_PUBLISHER'] ?? 'log').trim().toLowerCase();

  if (mode === 'gitlab') {
    logger.info('publisher.gitlab', { dry_run: false });

    return new GitLabPublisher({
      writer,
      ...(options.pilot && {
        onPublished: async (job, publication, fingerprints) => {
          const at = new Date().toISOString();
          await options.pilot?.record(job.projectId, job.mrIid, [
            { kind: publication.automatic
              ? 'auto'
              : 'explicit', key: publication.id, at },
            ...fingerprints.map((key) => ({ kind: 'finding' as const, key, at })),
          ]);
        },
      }),
      ...(botUsername && { botUsername }),
      ignoreStore: store,
      logger,
      resolvePosition: makeResolvePosition(reader, logger),
      localeFor: (projectId) => policyFor(projectId).locale,
      translator,
    });
  }

  logger.info('publisher.log', { dry_run: true });

  return new LogPublisher({ logger });
}

/**
 * Anchor a finding to its file/line in the MR diff using `diff_refs`.
 * Fetched once per `(project, mr, sha)`; missing line or refs → general note.
 */
function makeResolvePosition(
  reader: GitLabReader,
  logger: Logger,
): (job: JobKey, finding: Finding) => Promise<InlinePosition | undefined> {
  const cache = new Map<string, MrDiffRefs | undefined>();

  return async (job: JobKey, finding: Finding): Promise<InlinePosition | undefined> => {
    if (finding.lineStart === undefined)
      return undefined;

    const key = `${job.projectId}\u0000${String(job.mrIid)}\u0000${job.headSha}`;

    if (!cache.has(key))
      try {
        cache.set(key, await reader.getDiffRefs(job.projectId, job.mrIid));
      } catch (error: unknown) {
        logger.warn('gitlab.diff_refs.failed', {
          project_id: job.projectId,
          mr_iid: job.mrIid,
          error: error instanceof Error
            ? error.message
            : String(error),
        });

        cache.set(key, undefined);
      }

    const refs = cache.get(key);

    if (!refs)
      return undefined;

    return {
      baseSha: refs.baseSha,
      startSha: refs.startSha,
      headSha: refs.headSha,
      newPath: finding.filePath,
      newLine: finding.lineStart,
    };
  };
}

async function resolveBotUsername(
  reader: GitLabReader,
  logger: Logger,
): Promise<string | undefined> {
  const fromEnv = process.env['GITLAB_BOT_USERNAME']?.trim();

  if (fromEnv)
    return fromEnv;

  try {
    const username = await reader.getAuthenticatedUsername();

    logger.info('gitlab.bot_username', { username });

    return username;
  } catch (cause) {
    logger.warn('gitlab.bot_username.unknown', {
      error: cause instanceof Error
        ? cause.message
        : String(cause),
    });

    return undefined;
  }
}

function createHarnessEditor(livePolicy: LivePolicySource): PolicyHarnessEditor {
  const rootDir = process.cwd();
  const configured = process.env['MIRA_POLICY_CONFIG']?.trim();
  const files = new FilePolicyHarnessEditor({
    policyPath: configured || path.join(rootDir, '.mira-policy-unset.yml'),
  });
  const rejectPolicy = (): Promise<never> =>
    Promise.reject(new OperatorHarnessError('rejected', 'MIRA_POLICY_CONFIG is not set'));

  return {
    readPolicy: () => (configured
      ? files.readPolicy()
      : rejectPolicy()),
    writePolicy: async (config) => {
      if (!configured)
        return rejectPolicy();

      const next = await files.writePolicy(config);
      livePolicy.replace(next);
      return next;
    },
  };
}

function storeMode(): string {
  return (process.env['MIRA_STORE'] ?? 'sqlite').trim().toLowerCase();
}

function databaseUrl(): string {
  const url = (process.env['DATABASE_URL'] ?? process.env['POSTGRES_URL'])?.trim();
  if (!isPresent(url) || url.length === 0)
    throw new Error('MIRA_STORE=postgres requires DATABASE_URL (or POSTGRES_URL)');
  return url;
}

async function createStatusQuery(): Promise<SqliteReviewStatusQuery | PostgresReviewStatusQuery> {
  if (storeMode() === 'postgres')
    return new PostgresReviewStatusQuery({ pool: await createPgPool(databaseUrl()) });

  return new SqliteReviewStatusQuery({
    path: process.env['MIRA_DB_PATH'] ?? DEFAULT_DB_PATH,
  });
}

/**
 * Build the job queue. RabbitMQ is the only queue (`MIRA_QUEUE=rabbit`, the
 * default) and needs `RABBIT_URL`. The worker acks after a successful review.
 */
async function createQueue(logger: Logger, pilot?: PilotAnalytics): Promise<AppQueue> {
  const mode = (process.env['MIRA_QUEUE'] ?? 'rabbit').trim().toLowerCase();

  if (mode !== 'rabbit')
    throw new Error(`MIRA_QUEUE=${mode} is not supported; use rabbit`);

  const url = process.env['RABBIT_URL'];

  if (!url?.trim())
    throw new Error('MIRA_QUEUE=rabbit requires RABBIT_URL');

  const connection = await createRabbitConnection(url.trim());
  const prefix = process.env['MIRA_QUEUE_PREFIX']?.trim();
  const queueName = `${prefix || 'mira'}.review`;
  const dedup = await createRabbitDedup(logger);

  logger.info('queue.rabbit', { queue: queueName });

  return RabbitQueue.open({
    connection,
    queueName,
    dedup,
    ...(pilot && {
      observer: {
        observes: (project) => pilot.projects.includes(project),
        record: pilot.recordQueue.bind(pilot),
        unavailable: (project) => logger.warn('analytics.queue.unavailable', { project }),
      },
    }),
  });
}

/**
 * Build the state store. `MIRA_STORE=postgres` enables the Postgres store (needs
 * `DATABASE_URL`) for concurrent multi-worker writes; default `sqlite` is the
 * single-node MVP store.
 */
async function createStore(logger: Logger): Promise<AppStore> {
  if (storeMode() === 'postgres') {
    const pool = await createPgPool(databaseUrl());

    logger.info('store.postgres');

    return new PostgresStateStore({ pool });
  }

  const dbPath = process.env['MIRA_DB_PATH'] ?? DEFAULT_DB_PATH;

  logger.info('store.sqlite', { path: dbPath });

  return new SqliteStateStore({ path: dbPath });
}

async function createRabbitConnection(url: string): Promise<RabbitConnectionLike> {
  const specifier: string = 'amqplib';
  const mod = (await import(specifier)) as {
    connect: (connection: string) => Promise<RabbitConnectionLike>;
  };
  return mod.connect(url);
}

/**
 * Shared dedup needs Postgres (`DATABASE_URL` or `POSTGRES_URL`). Without it the
 * claim set lives in this process only.
 */
async function createRabbitDedup(logger: Logger): Promise<PendingDedup> {
  const url = process.env['DATABASE_URL'] ?? process.env['POSTGRES_URL'];

  if (!url?.trim()) {
    logger.warn('queue.rabbit.dedup', { shared: false });

    return new MemoryPendingDedup();
  }

  const pool = await createPgPool(url.trim());

  logger.info('queue.rabbit.dedup', { shared: true });

  return PgPendingDedup.open({
    query: async (text, params) => {
      const result = (await pool.query(text, params)) as { rowCount?: number | null };
      return { rowCount: result.rowCount ?? null };
    },
  });
}

/** Lazily import `pg` only when the Postgres store is selected (optional dep). */
async function createPgPool(connectionString: string): Promise<PgPoolLike> {
  const specifier: string = 'pg';
  type PgPoolCtor = new (config: { connectionString: string }) => PgPoolLike;
  const mod = (await import(specifier)) as { Pool?: PgPoolCtor; default?: { Pool?: PgPoolCtor } };
  const PoolCtor = mod.Pool ?? mod.default?.Pool;

  if (!PoolCtor)
    throw new Error('pg module did not export a Pool constructor');

  return new PoolCtor({ connectionString });
}

function readPositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw ?? fallback);
  return Number.isInteger(value) && value > 0
    ? value
    : fallback;
}

function concurrency(): number {
  return readPositiveInt(process.env['MAX_CONCURRENCY'], DEFAULT_CONCURRENCY);
}

/** Path to the dotenv file. Empty string disables load/persist. Default `.env`. */
function envFilePath(): string {
  return (process.env['MIRA_ENV_FILE'] ?? '.env').trim();
}

function healthPort(): number {
  return readPositiveInt(process.env['HEALTH_PORT'], DEFAULT_HEALTH_PORT);
}

function installShutdown(
  controller: AbortController,
  queue: AppQueue,
  logger: ReturnType<typeof createLogger>,
): void {
  const onSignal = (signal: string): void => {
    logger.info('shutdown.signal', { signal });

    controller.abort();
    queue.close();
  };
  process.once('SIGINT', () => onSignal('SIGINT'));
  process.once('SIGTERM', () => onSignal('SIGTERM'));
}

main().catch((err: unknown) => {
  const message = err instanceof Error
    ? err.message
    : String(err);
  // Composition-root failure (bad config, etc.): log and exit non-zero.
  process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'fatal', error: message })}\n`);
  process.exitCode = 1;
});

export { main };
