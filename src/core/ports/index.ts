/**
 * Ports — the only contract `core` depends on. Adapters in `../../adapters`
 * implement these against concrete systems (GitLab, ...).
 */

export type { DiffRefs } from '../../contracts/worker/index.ts';
export type { IntentExample, IntentMemory, IntentProposal, IntentTurn } from './intent-memory.ts';
export type { CiClaim, CiWatch, CiWatchStore, ReviewedHead } from './ci-watch.ts';
export type { VcsReader } from './vcs/index.ts';
export type { CiJob } from './vcs/index.ts';
export type { PresenceSnapshot } from './vcs/index.ts';
export type { VcsCiReader } from './vcs/index.ts';
export type { MrContext } from './vcs/index.ts';
export type { MrNote } from './vcs/index.ts';
export type { MrDiscussion } from './vcs/index.ts';
export type { InlinePosition } from './vcs/index.ts';
export type { VcsWriter } from './vcs/index.ts';
export type { IgnoreStore } from './state/index.ts';
export type { PublishInput } from './publishing/index.ts';
export type { Publisher } from './publishing/index.ts';
export type { Queue } from './queue/index.ts';
export type { ReviewKey } from './state/index.ts';
export type { StateStore } from './state/index.ts';
export type { Clock } from './time/index.ts';
export type { TranslationVars } from './i18n/index.ts';
export type { Translator } from './i18n/index.ts';
export type { CommandStatus } from './commands/index.ts';
export type { CommandMeta } from './commands/index.ts';
export type { CommandRecord } from './commands/index.ts';
export type { CommandLedger } from './commands/index.ts';
export type { BusStatus } from './commands/index.ts';
export type { CommandBus } from './commands/index.ts';
export { GUEST_ACCESS, MAINTAINER_ACCESS } from './hooks/index.ts';
export type { ProjectRef } from './hooks/index.ts';
export type { ProjectHook } from './hooks/index.ts';
export type { HookSpec } from './hooks/index.ts';
export type { ProjectHookAdmin } from './hooks/index.ts';
