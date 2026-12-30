# Changelog

All notable changes to `drizzle-spanner` are recorded here. Both packages in
this repository version and release in lockstep from a single `v<version>`
tag; see [RELEASING.md](RELEASING.md).

## [0.5.1](https://github.com/brandhaug/drizzle-spanner/compare/v0.5.0...v0.5.1) (2026-12-30)


### Miscellaneous

* **deps:** bump lint-staged from 17.7.0 to 17.7.1 ([#158](https://github.com/brandhaug/drizzle-spanner/issues/158)) ([80d0571](https://github.com/brandhaug/drizzle-spanner/commit/80d0571e2b0b6c81fcb38e0529dcf1251cc9af2b))
* **deps:** bump testcontainers from 12.2.3 to 12.2.4 ([#160](https://github.com/brandhaug/drizzle-spanner/issues/160)) ([73026bb](https://github.com/brandhaug/drizzle-spanner/commit/73026bbdd67923fa8e830ec5e8f83ab28385644a))

## [0.5.0](https://github.com/brandhaug/drizzle-spanner/compare/v0.4.0...v0.5.0) (2026-12-24)


### ⚠ BREAKING CHANGES

* resume partial migrations and support named schemas in the kit ([#157](https://github.com/brandhaug/drizzle-spanner/issues/157))

### Features

* resume partial migrations and support named schemas in the kit ([#157](https://github.com/brandhaug/drizzle-spanner/issues/157)) ([d9f82d4](https://github.com/brandhaug/drizzle-spanner/commit/d9f82d4cb93344999fd77165349ce8875f84f822)), closes [#18](https://github.com/brandhaug/drizzle-spanner/issues/18)


### Miscellaneous

* **deps:** bump typescript from 7.0.2 to 7.1.2 ([#155](https://github.com/brandhaug/drizzle-spanner/issues/155)) ([d9a17be](https://github.com/brandhaug/drizzle-spanner/commit/d9a17be8175c855beef376862314d674b99d20ec))

## [0.4.0](https://github.com/brandhaug/drizzle-spanner/compare/v0.3.3...v0.4.0) (2026-12-19)


### ⚠ BREAKING CHANGES

* **spanner:** Pass the value itself to a `json` column. If you currently pass `JSON.stringify(value)`, remove that call. A string is now stored as a JSON string.

### Bug Fixes

* **spanner:** round-trip bare JSON strings in json columns ([#154](https://github.com/brandhaug/drizzle-spanner/issues/154)) ([84be9f5](https://github.com/brandhaug/drizzle-spanner/commit/84be9f560589fb2bade2edae98fb4be6e147475b))


### Miscellaneous

* **deps:** bump testcontainers from 12.2.2 to 12.2.3 ([#149](https://github.com/brandhaug/drizzle-spanner/issues/149)) ([ed51ba5](https://github.com/brandhaug/drizzle-spanner/commit/ed51ba5d861c62359ec1c206c71d6ab9ee645c74))

## [0.3.3](https://github.com/brandhaug/drizzle-spanner/compare/v0.3.2...v0.3.3) (2026-12-19)


### Features

* **spanner:** add caller-managed transaction scopes, forceIndex, array inUnnest and stream retry bounds ([#151](https://github.com/brandhaug/drizzle-spanner/issues/151)) ([7d84ad2](https://github.com/brandhaug/drizzle-spanner/commit/7d84ad2edc33f51e89c64ecf5030c511fc9c36f0))

## [0.3.2](https://github.com/brandhaug/drizzle-spanner/compare/v0.3.1...v0.3.2) (2026-12-18)


### Features

* **spanner:** support named schema tables and lossless timestamp strings ([#150](https://github.com/brandhaug/drizzle-spanner/issues/150)) ([2efccf2](https://github.com/brandhaug/drizzle-spanner/commit/2efccf23ff9a3dfb68e6a0da1e35bdb651246bf1))


### Miscellaneous

* **deps:** bump @arethetypeswrong/cli from 0.18.5 to 0.18.6 ([#148](https://github.com/brandhaug/drizzle-spanner/issues/148)) ([a60b757](https://github.com/brandhaug/drizzle-spanner/commit/a60b75782e99207f0d690a4336cd67201aef58de))
* **deps:** bump @types/node from 26.6.11 to 26.6.12 ([#147](https://github.com/brandhaug/drizzle-spanner/issues/147)) ([74f40ee](https://github.com/brandhaug/drizzle-spanner/commit/74f40ee0c303d7f43a46b04fd7bced88a3ea1a86))
* **deps:** bump all-patch-updates dependencies ([#143](https://github.com/brandhaug/drizzle-spanner/issues/143)) ([3fde2fd](https://github.com/brandhaug/drizzle-spanner/commit/3fde2fd717bc1f2af2bbfeabc870c2b432bbf0d1))
* **deps:** bump lint-staged from 17.6.1 to 17.6.2 ([#140](https://github.com/brandhaug/drizzle-spanner/issues/140)) ([0ab863f](https://github.com/brandhaug/drizzle-spanner/commit/0ab863f2c3015e0b5f4222a631d2bebf202f990c))
* **deps:** bump lint-staged from 17.6.2 to 17.6.3 ([#145](https://github.com/brandhaug/drizzle-spanner/issues/145)) ([c6c91f6](https://github.com/brandhaug/drizzle-spanner/commit/c6c91f69b76c05714e28fc7bb733682ca1a9b2d9))
* **deps:** bump lint-staged from 17.6.3 to 17.7.0 ([#146](https://github.com/brandhaug/drizzle-spanner/issues/146)) ([cf10261](https://github.com/brandhaug/drizzle-spanner/commit/cf102618522d0a3f46648b18993b206929906956))
* **test:** run only affected tests with --changed ([#144](https://github.com/brandhaug/drizzle-spanner/issues/144)) ([63e46a0](https://github.com/brandhaug/drizzle-spanner/commit/63e46a0d64c136b9bc8bf53fab5176af04e2a232))

## [0.3.1](https://github.com/brandhaug/drizzle-spanner/compare/v0.3.0...v0.3.1) (2026-11-24)


### Miscellaneous

* **deps:** bump oxlint-tsgolint from 7.0.2007 to 7.0.2008 ([#138](https://github.com/brandhaug/drizzle-spanner/issues/138)) ([298f79e](https://github.com/brandhaug/drizzle-spanner/commit/298f79e90d152269c110ffab3e68db5065875742))

## [0.3.0](https://github.com/brandhaug/drizzle-spanner/compare/v0.2.0...v0.3.0) (2026-11-24)


### ⚠ BREAKING CHANGES

* take request options and a signal on raw SQL ([#135](https://github.com/brandhaug/drizzle-spanner/issues/135))
* type array elements as nullable ([#133](https://github.com/brandhaug/drizzle-spanner/issues/133))

### Features

* join tables and subqueries in selects ([#136](https://github.com/brandhaug/drizzle-spanner/issues/136)) ([5109a7d](https://github.com/brandhaug/drizzle-spanner/commit/5109a7dc57e53b1f1f04991b1594da60b0788ed4))
* take request options and a signal on raw SQL ([#135](https://github.com/brandhaug/drizzle-spanner/issues/135)) ([7dbb5b2](https://github.com/brandhaug/drizzle-spanner/commit/7dbb5b29fe656f381cfcf5f29f6b433ef9de92e5))


### Bug Fixes

* type .array().notNull() columns as non-null arrays ([#132](https://github.com/brandhaug/drizzle-spanner/issues/132)) ([e620cc6](https://github.com/brandhaug/drizzle-spanner/commit/e620cc63495233bf5f46810ba8d9b12abd8172c8))
* type array elements as nullable ([#133](https://github.com/brandhaug/drizzle-spanner/issues/133)) ([2b291c7](https://github.com/brandhaug/drizzle-spanner/commit/2b291c79ed49b0d83982280aa204f1c52f8cc9e4))


### Performance Improvements

* read single-use when a read is cancellable ([#134](https://github.com/brandhaug/drizzle-spanner/issues/134)) ([060fa22](https://github.com/brandhaug/drizzle-spanner/commit/060fa227ef8bcb5614792e0d205b00ec5c238636))


### Miscellaneous

* **deps:** bump all-patch-updates dependencies ([#125](https://github.com/brandhaug/drizzle-spanner/issues/125)) ([a1eba06](https://github.com/brandhaug/drizzle-spanner/commit/a1eba06c8eb2dd42060fe6049360d587b79e96d1))
* **deps:** bump oxc dependencies ([#124](https://github.com/brandhaug/drizzle-spanner/issues/124)) ([804da03](https://github.com/brandhaug/drizzle-spanner/commit/804da036c4846532cb8fa359a723eaf11aae233f))

## [0.2.0](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.9...v0.2.0) (2026-11-24)


### ⚠ BREAKING CHANGES

* support drizzle-orm 1.0.0-rc.6 ([#126](https://github.com/brandhaug/drizzle-spanner/issues/126))

### Features

* compose selects and set Spanner request options ([#129](https://github.com/brandhaug/drizzle-spanner/issues/129)) ([649c40e](https://github.com/brandhaug/drizzle-spanner/commit/649c40e29a7de80fd8bcd7fc098b2ff8dae6f2cc))
* support drizzle-orm 1.0.0-rc.6 ([#126](https://github.com/brandhaug/drizzle-spanner/issues/126)) ([1a6a4b4](https://github.com/brandhaug/drizzle-spanner/commit/1a6a4b423cb9818204dabbe849bf93e598ef9c33))


### Bug Fixes

* accept the driver's Database in drizzle() ([#128](https://github.com/brandhaug/drizzle-spanner/issues/128)) ([c66802f](https://github.com/brandhaug/drizzle-spanner/commit/c66802f081b89e6633a29865cbbc99af33d0c32e))
* **kit:** pull schemas with search indexes and colliding column names ([#127](https://github.com/brandhaug/drizzle-spanner/issues/127)) ([5fe50bc](https://github.com/brandhaug/drizzle-spanner/commit/5fe50bc718a7acac3a58fbb2f87459719b30ab2a))


### Miscellaneous

* **deps:** bump @types/node from 26.6.5 to 26.6.6 ([#121](https://github.com/brandhaug/drizzle-spanner/issues/121)) ([33dd92f](https://github.com/brandhaug/drizzle-spanner/commit/33dd92fcc2dab250c53ad5e98ef504d4e1672155))
* **deps:** bump oxc dependencies ([#120](https://github.com/brandhaug/drizzle-spanner/issues/120)) ([4ac56ae](https://github.com/brandhaug/drizzle-spanner/commit/4ac56ae77175614f02b23f050bff05fb42b09739))
* **deps:** bump oxc dependencies ([#122](https://github.com/brandhaug/drizzle-spanner/issues/122)) ([cd967c8](https://github.com/brandhaug/drizzle-spanner/commit/cd967c848ac45730d25109caf372023bb73c6d0a))
* **deps:** bump oxc dependencies ([#123](https://github.com/brandhaug/drizzle-spanner/issues/123)) ([0983677](https://github.com/brandhaug/drizzle-spanner/commit/0983677f45a6de1c1e94e65466c6d80781956add))
* **deps:** bump oxlint-tsgolint from 7.0.2004 to 7.0.2005 ([#118](https://github.com/brandhaug/drizzle-spanner/issues/118)) ([d6464cf](https://github.com/brandhaug/drizzle-spanner/commit/d6464cf1d457e1dcbda1391f1f4c1f2a4f961080))

## [0.1.9](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.8...v0.1.9) (2026-10-25)

### Bug Fixes

- **security:** override 1 vulnerable transitive dependency ([#115](https://github.com/brandhaug/drizzle-spanner/issues/115)) ([632fe7a](https://github.com/brandhaug/drizzle-spanner/commit/632fe7a895710bf1359fac388c21023f119e85b1))

### Miscellaneous

- **deps:** bump oxc dependencies ([#114](https://github.com/brandhaug/drizzle-spanner/issues/114)) ([91e2a35](https://github.com/brandhaug/drizzle-spanner/commit/91e2a351a415808f86505818a225a5c08a8a4d89))

## [0.1.8](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.7...v0.1.8) (2026-10-22)

### Miscellaneous

- **tooling:** upgrade Bun to 1.4.4 ([#112](https://github.com/brandhaug/drizzle-spanner/issues/112)) ([2769d78](https://github.com/brandhaug/drizzle-spanner/commit/2769d785af41da40a5e28856a7f35bfbea1ca2c8))

## [0.1.7](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.6...v0.1.7) (2026-10-20)

### Miscellaneous

- **deps:** group coupled catalog updates ([#110](https://github.com/brandhaug/drizzle-spanner/issues/110)) ([6c09425](https://github.com/brandhaug/drizzle-spanner/commit/6c09425111b27a58cc27f036597a323fc59bcccd))

## [0.1.6](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.5...v0.1.6) (2026-10-20)

### Bug Fixes

- **security:** update vulnerable Spanner development dependencies ([#109](https://github.com/brandhaug/drizzle-spanner/issues/109)) ([a8aa9d6](https://github.com/brandhaug/drizzle-spanner/commit/a8aa9d6e59c2ab760f30489207f46e61251f90a8))

### Miscellaneous

- **deps:** bump @google-cloud/spanner from 9.0.0 to 9.1.0 ([#107](https://github.com/brandhaug/drizzle-spanner/issues/107)) ([7fc4ffe](https://github.com/brandhaug/drizzle-spanner/commit/7fc4ffe89b0d02f85dc6c2d0c265e0df50c5ec74))
- **deps:** bump @types/node from 26.6.3 to 26.6.4 ([#96](https://github.com/brandhaug/drizzle-spanner/issues/96)) ([16998a7](https://github.com/brandhaug/drizzle-spanner/commit/16998a77945f1ee917dd23d8d9ce0a3151b5c05c))
- **deps:** bump @types/node from 26.6.4 to 26.6.5 ([#101](https://github.com/brandhaug/drizzle-spanner/issues/101)) ([7e666b1](https://github.com/brandhaug/drizzle-spanner/commit/7e666b1e225c16f104c86ece811b2414104b0286))
- **deps:** bump oxfmt from 0.71.0 to 0.72.0 ([#98](https://github.com/brandhaug/drizzle-spanner/issues/98)) ([fa9fded](https://github.com/brandhaug/drizzle-spanner/commit/fa9fded0ece020edd5ba6ecd1fce7b4d835606ea))
- **deps:** bump oxfmt from 0.72.0 to 0.73.0 ([#104](https://github.com/brandhaug/drizzle-spanner/issues/104)) ([21834de](https://github.com/brandhaug/drizzle-spanner/commit/21834de66e577cdacb98f19466ea20fcb7180907))
- **deps:** bump oxlint from 1.86.0 to 1.87.0 ([#99](https://github.com/brandhaug/drizzle-spanner/issues/99)) ([7d7a8a7](https://github.com/brandhaug/drizzle-spanner/commit/7d7a8a7e744b3368862e4a89c40996e5429270a2))
- **deps:** bump oxlint from 1.87.0 to 1.88.0 ([#105](https://github.com/brandhaug/drizzle-spanner/issues/105)) ([8c47b36](https://github.com/brandhaug/drizzle-spanner/commit/8c47b36b68d4802184660521dff9e40ad5ada19f))
- **deps:** bump oxlint-tsgolint from 7.0.2003 to 7.0.2004 ([#102](https://github.com/brandhaug/drizzle-spanner/issues/102)) ([7932238](https://github.com/brandhaug/drizzle-spanner/commit/7932238b831e4f55b3c28213dd9440c1c4f37834))
- **deps:** bump testcontainers from 12.1.0 to 12.2.0 ([#93](https://github.com/brandhaug/drizzle-spanner/issues/93)) ([a0e5ed7](https://github.com/brandhaug/drizzle-spanner/commit/a0e5ed740f2e7aa2a40afd33bf8792d5e62b4e53))
- **deps:** bump testcontainers from 12.2.0 to 12.2.1 ([#106](https://github.com/brandhaug/drizzle-spanner/issues/106)) ([02dc2d6](https://github.com/brandhaug/drizzle-spanner/commit/02dc2d6bde1fee1e603045e0411f39260e98a882))
- **deps:** bump ultracite from 7.12.1 to 7.12.2 ([#94](https://github.com/brandhaug/drizzle-spanner/issues/94)) ([fb2ac44](https://github.com/brandhaug/drizzle-spanner/commit/fb2ac44eea3be3186eb2266ff5ca6276ce890476))
- **deps:** bump ultracite from 7.12.2 to 7.12.4 ([#100](https://github.com/brandhaug/drizzle-spanner/issues/100)) ([9bf1d00](https://github.com/brandhaug/drizzle-spanner/commit/9bf1d008d6b5ccdec07648cb4c473676a79b27fe))
- **deps:** bump ultracite from 7.12.4 to 8.0.0 ([#103](https://github.com/brandhaug/drizzle-spanner/issues/103)) ([f115d16](https://github.com/brandhaug/drizzle-spanner/commit/f115d1683bab36cbec842fc65247088d63407aba))
- **deps:** bump ultracite from 8.0.0 to 8.0.1 ([#108](https://github.com/brandhaug/drizzle-spanner/issues/108)) ([60f6421](https://github.com/brandhaug/drizzle-spanner/commit/60f6421ae2ef14a61c6d017938ae7fa2076cb302))
- remove repository custom skills ([#97](https://github.com/brandhaug/drizzle-spanner/issues/97)) ([ca79646](https://github.com/brandhaug/drizzle-spanner/commit/ca79646964a8821d90bea8d91fddd53dc823dcbd))

## [0.1.5](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.4...v0.1.5) (2026-10-01)

### Miscellaneous

- **deps:** bump oxfmt from 0.70.0 to 0.71.0 ([#90](https://github.com/brandhaug/drizzle-spanner/issues/90)) ([7d64a2d](https://github.com/brandhaug/drizzle-spanner/commit/7d64a2de7f23fcc227901c242b2155233fd61323))
- **deps:** bump oxlint from 1.85.0 to 1.86.0 ([#91](https://github.com/brandhaug/drizzle-spanner/issues/91)) ([c66c532](https://github.com/brandhaug/drizzle-spanner/commit/c66c532e93c85fec8717eca64540b237c63791a2))

## [0.1.4](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.3...v0.1.4) (2026-10-01)

### Bug Fixes

- **security:** override 1 vulnerable transitive dependency ([#88](https://github.com/brandhaug/drizzle-spanner/issues/88)) ([8d9e3e5](https://github.com/brandhaug/drizzle-spanner/commit/8d9e3e5398a4976775775a7d48e6403855709033))

## [0.1.3](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.2...v0.1.3) (2026-10-01)

### Bug Fixes

- **security:** override 2 vulnerable transitive dependencies ([#85](https://github.com/brandhaug/drizzle-spanner/issues/85)) ([1786e4d](https://github.com/brandhaug/drizzle-spanner/commit/1786e4df3f034b36b1b442b6574f114170a6b3e6))

### Miscellaneous

- **deps:** bump ultracite from 7.12.0 to 7.12.1 ([#84](https://github.com/brandhaug/drizzle-spanner/issues/84)) ([1cfd37f](https://github.com/brandhaug/drizzle-spanner/commit/1cfd37f06050eb367a5ea38a34afa80a6e3b44b0))

## [0.1.2](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.1...v0.1.2) (2026-10-01)

### Bug Fixes

- **security:** override 7 vulnerable transitive dependencies ([#81](https://github.com/brandhaug/drizzle-spanner/issues/81)) ([8bec0e7](https://github.com/brandhaug/drizzle-spanner/commit/8bec0e7b5bb7e5803d340c961222488bb2490d9e))

### Miscellaneous

- **deps:** bump @types/node from 26.6.1 to 26.6.2 ([#76](https://github.com/brandhaug/drizzle-spanner/issues/76)) ([9328a58](https://github.com/brandhaug/drizzle-spanner/commit/9328a58e43298ecac5b7a6c0a5eba0a672afd63a))
- **deps:** bump @types/node from 26.6.2 to 26.6.3 ([#82](https://github.com/brandhaug/drizzle-spanner/issues/82)) ([c6ebf71](https://github.com/brandhaug/drizzle-spanner/commit/c6ebf71cd27d4a6a1638aaec0a49e7efcbec0705))
- **deps:** bump lint-staged from 17.5.1 to 17.6.0 ([#83](https://github.com/brandhaug/drizzle-spanner/issues/83)) ([710ad63](https://github.com/brandhaug/drizzle-spanner/commit/710ad63c5cdafe940db081b4fa8411eb042977d9))
- **deps:** bump oxfmt from 0.68.0 to 0.70.0 ([#78](https://github.com/brandhaug/drizzle-spanner/issues/78)) ([a9064c5](https://github.com/brandhaug/drizzle-spanner/commit/a9064c5d01ff6ff60c23b59849090e19528e7a29))
- **deps:** bump oxlint from 1.83.0 to 1.85.0 ([#79](https://github.com/brandhaug/drizzle-spanner/issues/79)) ([4f0cdc2](https://github.com/brandhaug/drizzle-spanner/commit/4f0cdc2f5fa62a1c3c6c8a2aed02553a493c5873))
- **deps:** bump oxlint-tsgolint from 7.0.2002 to 7.0.2003 ([#80](https://github.com/brandhaug/drizzle-spanner/issues/80)) ([f81a0b8](https://github.com/brandhaug/drizzle-spanner/commit/f81a0b83f69845d5fe9cf5e6e5554ee7f5f64fd0))

## [0.1.1](https://github.com/brandhaug/drizzle-spanner/compare/v0.1.0...v0.1.1) (2026-09-21)

### Miscellaneous

- **deps:** bump @google-cloud/spanner from 8.11.0 to 8.12.0 ([#69](https://github.com/brandhaug/drizzle-spanner/issues/69)) ([08c7b23](https://github.com/brandhaug/drizzle-spanner/commit/08c7b236d517ff02f74b3301ce0abd135ef49d1b))
- **deps:** bump @types/node from 26.4.1 to 26.6.1 ([#71](https://github.com/brandhaug/drizzle-spanner/issues/71)) ([2367dd3](https://github.com/brandhaug/drizzle-spanner/commit/2367dd3afe96b37631a8158edb6e62feb0cb6351))
- **deps:** bump lint-staged from 17.4.1 to 17.5.0 ([#62](https://github.com/brandhaug/drizzle-spanner/issues/62)) ([12482cf](https://github.com/brandhaug/drizzle-spanner/commit/12482cfe93b7987f2a3cea056de40c98b9eb84ce))
- **deps:** bump lint-staged from 17.5.0 to 17.5.1 ([#68](https://github.com/brandhaug/drizzle-spanner/issues/68)) ([d79b358](https://github.com/brandhaug/drizzle-spanner/commit/d79b3586550b74e177e2d5e0554a8c753690de03))
- **deps:** bump oxfmt from 0.66.0 to 0.67.0 ([#64](https://github.com/brandhaug/drizzle-spanner/issues/64)) ([9310ab4](https://github.com/brandhaug/drizzle-spanner/commit/9310ab4dc19667a6c7e09a1209d1550466b2b620))
- **deps:** bump oxfmt from 0.67.0 to 0.68.0 ([#72](https://github.com/brandhaug/drizzle-spanner/issues/72)) ([c43f219](https://github.com/brandhaug/drizzle-spanner/commit/c43f21970e0bca2f24588fc6aaed06ade0981c74))
- **deps:** bump oxlint from 1.81.0 to 1.82.0 ([#65](https://github.com/brandhaug/drizzle-spanner/issues/65)) ([d1f77b4](https://github.com/brandhaug/drizzle-spanner/commit/d1f77b4f11f9ad0fc3f74e26bdb420c8b4653a7c))
- **deps:** bump oxlint from 1.82.0 to 1.83.0 ([#73](https://github.com/brandhaug/drizzle-spanner/issues/73)) ([f0bd084](https://github.com/brandhaug/drizzle-spanner/commit/f0bd084f5197c85cd44b2210d8d001fd508c5ec7))
- **deps:** bump oxlint-tsgolint from 7.0.2001 to 7.0.2002 ([#75](https://github.com/brandhaug/drizzle-spanner/issues/75)) ([a57f92d](https://github.com/brandhaug/drizzle-spanner/commit/a57f92d8a945e9463ff8360cd57fb94de5765764))
- **deps:** bump ultracite from 7.10.7 to 7.11.0 ([#57](https://github.com/brandhaug/drizzle-spanner/issues/57)) ([0c2f790](https://github.com/brandhaug/drizzle-spanner/commit/0c2f7903d44625e1018739e4b831b3cc1c7d6f17))
- **deps:** bump ultracite from 7.11.0 to 7.11.1 ([#67](https://github.com/brandhaug/drizzle-spanner/issues/67)) ([2d0094a](https://github.com/brandhaug/drizzle-spanner/commit/2d0094a3325e0dcea2734ab87e4ee908df06710b))
- **deps:** bump ultracite from 7.11.1 to 7.12.0 ([#74](https://github.com/brandhaug/drizzle-spanner/issues/74)) ([2622de4](https://github.com/brandhaug/drizzle-spanner/commit/2622de49ca9ef0af9b56645859546508adb955c5))

## 0.1.0

Initial release.

- Spanner GoogleSQL dialect for Drizzle ORM v1 beta: `spannerTable`, the full
  column-builder set, `drizzle()` entry point, and `drizzle.mock()`.
- Read-write transactions with automatic `ABORTED` retries, read-only
  transactions with staleness bounds, single-use stale reads via
  `withStaleness`, and a `bufferedMutations` transaction mode.
- Upsert via `INSERT OR UPDATE` / `INSERT OR IGNORE`, `.returning()` via
  `THEN RETURN`.
- Relational queries compiled to correlated `ARRAY(SELECT AS STRUCT)`
  subqueries.
- Typed `SpannerError` taxonomy; error messages carry parameter names, never
  values.
- Runtime migrator at `drizzle-spanner/migrator`.
