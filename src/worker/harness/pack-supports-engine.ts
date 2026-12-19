/** True when the pack lists no engines, or lists this engine name. */
import type { HarnessPack } from '../ports/index.ts';

export function packSupportsEngine(pack: HarnessPack, engine: string): boolean {
  return !pack.engines || pack.engines.includes(engine);
}
