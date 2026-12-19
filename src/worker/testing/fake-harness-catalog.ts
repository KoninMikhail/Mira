import type { HarnessCatalog, HarnessPack } from '../ports/index.ts';
import { testHarnessPack } from './test-harness-pack.ts';

export class FakeHarnessCatalog implements HarnessCatalog {
  readonly defaultPack: string;
  readonly #pack: HarnessPack;
  readonly #byModel: Readonly<Record<string, HarnessPack>>;

  constructor(
    pack: HarnessPack = testHarnessPack(),
    byModel: Readonly<Record<string, HarnessPack>> = {},
  ) {
    this.defaultPack = pack.name;
    this.#pack = pack;
    this.#byModel = byModel;
  }

  forModel(model: string): HarnessPack {
    return this.#byModel[model] ?? this.#pack;
  }

  packs(): readonly HarnessPack[] {
    return [this.#pack, ...Object.values(this.#byModel)].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }

  routed(): readonly HarnessPack[] {
    return this.packs();
  }
}
