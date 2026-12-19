import { readHarnessTree } from '../../adapters/harness/fs/index.ts';
import type { WorkerConfig } from '../../config/worker.ts';
import { buildHarnessCatalog } from '../../worker/harness/index.ts';
import type { HarnessCatalog } from '../../worker/ports/index.ts';

export async function createHarnessCatalog(config: WorkerConfig): Promise<HarnessCatalog> {
  return buildHarnessCatalog(await readHarnessTree(config.harnessDir));
}
