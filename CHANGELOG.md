# Changelog

## [0.2.3](https://github.com/KoninMikhail/Mira/compare/v0.2.2...v0.2.3) (2026-12-24)


### Bug Fixes

* **chatops:** keep follow-up questions grounded in the original discussion ([8a0960a](https://github.com/KoninMikhail/Mira/commit/8a0960a8c621fa41d25582dfc7470d93a73d33b4))
* **chatops:** keep follow-up questions grounded in the original discussion ([2fce245](https://github.com/KoninMikhail/Mira/commit/2fce2458faff80c593a12974df27bca073a809ae))

## [0.2.2](https://github.com/KoninMikhail/Mira/compare/v0.2.1...v0.2.2) (2026-12-24)


### Bug Fixes

* **core:** run explicit review on closed merge requests ([b825966](https://github.com/KoninMikhail/Mira/commit/b825966a0ad1a2a6ce9a22a2ad11d91d22bc9798))
* **core:** run explicit review on closed merge requests ([a99c29d](https://github.com/KoninMikhail/Mira/commit/a99c29deb9a56e0270344a0360dcb0641e36bfe4))

## [0.2.1](https://github.com/KoninMikhail/Mira/compare/v0.2.0...v0.2.1) (2026-12-23)


### Features

* **api:** add scoped pilot analytics with calendar trend exports ([186e510](https://github.com/KoninMikhail/Mira/commit/186e51023f85b6c7a7a7bea64304de89c02fa92a))
* **api:** report review latency, overdue work and mean intake depth ([2505daf](https://github.com/KoninMikhail/Mira/commit/2505dafd1e0fb7fc1909e57fea6c54bd31674f1b))
* **chatops:** ack tagged notes in-thread and edit that status later ([be55250](https://github.com/KoninMikhail/Mira/commit/be552505cdcd4949bf4f2502b61bef1127a84ccc))
* **chatops:** ack tagged notes in-thread and edit that status later ([77990b5](https://github.com/KoninMikhail/Mira/commit/77990b525d1fb275c12699a37c49fa8a761843f9))
* **chatops:** add help, status, unignore and describe commands ([423c90f](https://github.com/KoninMikhail/Mira/commit/423c90f64d82b218148546f0576e5b39acb563b5))
* **chatops:** answer explicit MR questions without interrupting discussions ([100f9ba](https://github.com/KoninMikhail/Mira/commit/100f9ba8f81759e9c9e1e0ec88691756728b6383))
* **chatops:** answer unknown [@mira](https://github.com/mira) text with a joke, not the model ([aa8432d](https://github.com/KoninMikhail/Mira/commit/aa8432d55368e0a8d124fa7e4ddfb71c91aa1ff7))
* **chatops:** preserve author context in MR descriptions and reviews ([a8818a4](https://github.com/KoninMikhail/Mira/commit/a8818a4aaeaa0cfad9e7b5ff4aa8fbbabc89cd08))
* **chatops:** recognize common developer requests before calling the classifier ([4b83803](https://github.com/KoninMikhail/Mira/commit/4b838038b98def3fa7870a785e9af7782249b816))
* **chatops:** route natural MR requests with confirmed project vocabulary ([f4fbde2](https://github.com/KoninMikhail/Mira/commit/f4fbde2af4afa6c66631ee05fde6ba1b2535f0b0))
* **core:** add a read-only listActive to CommandLedger ([3b74027](https://github.com/KoninMikhail/Mira/commit/3b7402730ec1e9ea91c1958f44ea908df931f339))
* **core:** persist CI waits and refresh GitLab merge readiness ([cdbff0d](https://github.com/KoninMikhail/Mira/commit/cdbff0d1492646d8b610e1c57261fee606c25eca))
* **core:** resume deferred reviews after merge conflicts clear ([21d644e](https://github.com/KoninMikhail/Mira/commit/21d644eadb7abc163e85ce5c743bc6d3a1fc37d1))
* ship ChatOps, CI waits, and pilot analytics ([6c0eff4](https://github.com/KoninMikhail/Mira/commit/6c0eff4fe1cc451170b8e4667e5c3c0b83ca4c6f))
* **store:** add unignore to the IgnoreStore port ([44a6fc5](https://github.com/KoninMikhail/Mira/commit/44a6fc5d9170f7930dd82c72486c281158485b91))


### Bug Fixes

* **chatops:** distinguish direct requests from examples and reported speech ([f30d07d](https://github.com/KoninMikhail/Mira/commit/f30d07d034075f96c0fbb8df4422333de14025de))
* **chatops:** expand and sharpen the tagged-status joke pools ([5c70427](https://github.com/KoninMikhail/Mira/commit/5c704270f0838ca42e071ed27413f27d9ad4ffe3))
* **chatops:** follow the current MR head before dispatching review ([4f80803](https://github.com/KoninMikhail/Mira/commit/4f80803498f40748b9e12a29c0559153edf4ec6e))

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
