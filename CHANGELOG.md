# Changelog

## [0.2.0](https://github.com/KoninMikhail/Mira/compare/v0.1.1...v0.2.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **deploy:** operators who pinned MIRA_WORKER_IMAGE to .../worker:<version> or .../worker-<cli>:<version> must switch to .../worker-api:<version> or .../worker-cli-<cli>:<version>. Old images stay in GHCR for older versions.

### Features

* **deploy:** name the API worker image worker-api and CLI images worker-cli-* ([1274373](https://github.com/KoninMikhail/Mira/commit/1274373ce063ee0554fc4b444e7dc4f1b0a52587))

## [0.1.1](https://github.com/KoninMikhail/Mira/compare/v0.1.0...v0.1.1) (2026-12-23)


### Features

* **config:** allow the cli engine to start without a model API key ([a89c60d](https://github.com/KoninMikhail/Mira/commit/a89c60dd4adddfa8d4f9788554358b65c56cd39d))
* **deploy:** add one worker image per agent CLI ([dde6f84](https://github.com/KoninMikhail/Mira/commit/dde6f843a2365744ea03ec93b28cb998acea386a))
* publish one worker image per agent CLI ([d8bc381](https://github.com/KoninMikhail/Mira/commit/d8bc3814502bf086cd291d245c5a18122b3e6876))

## 0.1.0 (2026-12-19)


### Features

* publish the migrated Mira tree as the initial history ([930762b](https://github.com/KoninMikhail/Mira/commit/930762b0f523cb43a5bad0a65df515ea41424efc))

## Changelog
