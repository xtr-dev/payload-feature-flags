# Changelog

## [0.8.2](https://github.com/xtr-dev/payload-feature-flags/compare/v0.8.1...v0.8.2) - 2026-12-18

### Fixes
- disable the dashboard fields of flags a query-based update rule leaves out ([#130](https://github.com/xtr-dev/payload-feature-flags/issues/130)) ([552ef03](https://github.com/xtr-dev/payload-feature-flags/commit/552ef03ea5b42395adb6d3cf04ffb9a0e436132b))
- dashboard breadcrumb in the list view, checkbox names and notice contrast ([#129](https://github.com/xtr-dev/payload-feature-flags/issues/129)) ([c7cdc6c](https://github.com/xtr-dev/payload-feature-flags/commit/c7cdc6c0fedffad80f09fa38d0ff8fc58ef5cb83))
- validate rollout percentage and variant weights on a switched-off flag ([#127](https://github.com/xtr-dev/payload-feature-flags/issues/127)) ([d130bde](https://github.com/xtr-dev/payload-feature-flags/commit/d130bde0bb3d234ab3149092388cc6299f2af2dc))

### Other
- say that UPGRADING.md also lists patch releases that change behaviour ([#128](https://github.com/xtr-dev/payload-feature-flags/issues/128)) ([a2469e6](https://github.com/xtr-dev/payload-feature-flags/commit/a2469e60b7a57acf2d23ebd2ac1bd99b5061852d))

## [0.8.1](https://github.com/xtr-dev/payload-feature-flags/compare/v0.8.0...v0.8.1) - 2026-12-18

### Fixes
- advertise the MCP tool arguments in full with zod 3 and zod 4 ([#126](https://github.com/xtr-dev/payload-feature-flags/issues/126)) ([a4b7996](https://github.com/xtr-dev/payload-feature-flags/commit/a4b7996c021617992be32ecdb0325a68a4203d5c))

### Other
- pin the upgrade test to the v1 tag of the shared workflows ([#125](https://github.com/xtr-dev/payload-feature-flags/issues/125)) ([fe33d89](https://github.com/xtr-dev/payload-feature-flags/commit/fe33d896ee117fc1ff008826ee16fd567d5f4f12))
- run the shared upgrade test ([#124](https://github.com/xtr-dev/payload-feature-flags/issues/124)) ([6d0df95](https://github.com/xtr-dev/payload-feature-flags/commit/6d0df95e9cbe45ce007c279aa9b231538b8d8d12))
- point to UPGRADING.md for breaking changes instead of naming the latest ([#123](https://github.com/xtr-dev/payload-feature-flags/issues/123)) ([75eb8dc](https://github.com/xtr-dev/payload-feature-flags/commit/75eb8dc020c404283df4fd7b9446b508c8607891))
- name who does what, split read-twice sentences ([#122](https://github.com/xtr-dev/payload-feature-flags/issues/122)) ([6a277fa](https://github.com/xtr-dev/payload-feature-flags/commit/6a277faa65fbb7b9f6545c3542aa8eecf83ec584))
- plainer wording, shorter paragraphs, no contractions ([#121](https://github.com/xtr-dev/payload-feature-flags/issues/121)) ([c0862f2](https://github.com/xtr-dev/payload-feature-flags/commit/c0862f25e01e1cc5679d8d043cf4acedb4210f37))
- add a Works with section to the README ([#120](https://github.com/xtr-dev/payload-feature-flags/issues/120)) ([e163f40](https://github.com/xtr-dev/payload-feature-flags/commit/e163f4077276d2df0a95b0a0af108fea62dc45e9))
- link the Kiln live demo ([#119](https://github.com/xtr-dev/payload-feature-flags/issues/119)) ([adc04f4](https://github.com/xtr-dev/payload-feature-flags/commit/adc04f440c763fd0ffc35e25db678cb0dc4b9a0f))

## [0.8.0](https://github.com/xtr-dev/payload-feature-flags/compare/v0.7.0...v0.8.0) - 2026-12-14

### Breaking
- require Node.js ^22.23.5, ^24.22.3 or >=26.13.1 ([#113](https://github.com/xtr-dev/payload-feature-flags/issues/113)) ([bcf4aef](https://github.com/xtr-dev/payload-feature-flags/commit/bcf4aef03636ace21f0b38cde27b3a14db28b6b6))

### Features
- add an /mcp entry point with tools for the Payload MCP plugin ([#116](https://github.com/xtr-dev/payload-feature-flags/issues/116)) ([900d16f](https://github.com/xtr-dev/payload-feature-flags/commit/900d16f633b2e965c4fce7854d799bb241c8e55a))

### Other
- name the 0.8.0 section in the upgrade guide ([#117](https://github.com/xtr-dev/payload-feature-flags/issues/117)) ([ba9224d](https://github.com/xtr-dev/payload-feature-flags/commit/ba9224de4e2fd0361de1e45114f4f4388e907ee0))
- **deps-dev:** bump @types/node from 22.20.7 to 22.20.8 in the development group across 1 directory ([#112](https://github.com/xtr-dev/payload-feature-flags/issues/112)) ([a77d296](https://github.com/xtr-dev/payload-feature-flags/commit/a77d296d9693a2c3e8ea68913868e2e6e1f7d72a))
- **deps-dev:** move to vitest 5 and vite-tsconfig-paths 6 ([#115](https://github.com/xtr-dev/payload-feature-flags/issues/115)) ([9c98f98](https://github.com/xtr-dev/payload-feature-flags/commit/9c98f98a12afd1c0a9e07f006b542b7a54d252dc))
- **deps:** bump the actions group across 1 directory with 3 updates ([#99](https://github.com/xtr-dev/payload-feature-flags/issues/99)) ([fd16827](https://github.com/xtr-dev/payload-feature-flags/commit/fd168278c14a2faa62790cb08eaa0540ca2dde13))
- ignore majors that Dependabot cannot land yet ([#111](https://github.com/xtr-dev/payload-feature-flags/issues/111)) ([8568b6c](https://github.com/xtr-dev/payload-feature-flags/commit/8568b6c069083fb624190ceab03ad5706e3e69a8))
- **deps-dev:** bump cross-env from 7.0.3 to 10.1.0 ([#106](https://github.com/xtr-dev/payload-feature-flags/issues/106)) ([671cd64](https://github.com/xtr-dev/payload-feature-flags/commit/671cd64ddf813965e89632e412bac2c75ac83ac8))
- **deps-dev:** bump the development group across 1 directory with 8 updates ([#110](https://github.com/xtr-dev/payload-feature-flags/issues/110)) ([7eaa8c4](https://github.com/xtr-dev/payload-feature-flags/commit/7eaa8c44d770edd2ccc2443c3c12a2894d10de76))

## [0.7.0](https://github.com/xtr-dev/payload-feature-flags/compare/v0.6.0...v0.7.0) - 2026-12-13

### Breaking
- treat an empty user ID as no user in the helpers, hooks and bucketing functions ([#108](https://github.com/xtr-dev/payload-feature-flags/issues/108)) ([aa5168c](https://github.com/xtr-dev/payload-feature-flags/commit/aa5168c3a1d48fdfaf1a55f0fd6c6ba3e41ecc68))

### Other
- name the 0.7.0 section in the upgrade guide ([#109](https://github.com/xtr-dev/payload-feature-flags/issues/109)) ([94c7873](https://github.com/xtr-dev/payload-feature-flags/commit/94c7873eb4df3102866f2c53dc80943f29a3bcfe))
- leave Payload version updates out of Dependabot ([#102](https://github.com/xtr-dev/payload-feature-flags/issues/102)) ([b7d7301](https://github.com/xtr-dev/payload-feature-flags/commit/b7d7301ee9e9c127dc8b660e44aba8a6a1e175a4))
- **deps:** clear the open Dependabot alerts (development-only) ([#100](https://github.com/xtr-dev/payload-feature-flags/issues/100)) ([aac14a5](https://github.com/xtr-dev/payload-feature-flags/commit/aac14a50cb6c76d5c6c4dd91c5f1949dcafedf17))
- limit the PR workflow's token, skip the review when its secret is absent, add Dependabot configuration ([#98](https://github.com/xtr-dev/payload-feature-flags/issues/98)) ([a2c8f38](https://github.com/xtr-dev/payload-feature-flags/commit/a2c8f387150c512553be16052a48078f2d0bc535))

## [0.6.0](https://github.com/xtr-dev/payload-feature-flags/compare/v0.5.0...v0.6.0) - 2026-12-13

### Features
- add enableReadOnlyNotice to leave out the dashboard's read-only line ([#95](https://github.com/xtr-dev/payload-feature-flags/issues/95)) ([e36d209](https://github.com/xtr-dev/payload-feature-flags/commit/e36d20935acd121b84748fe113f91bf2c7da893d))

### Fixes
- read the dashboard's flags as the logged-in user, under the collection's access rules ([#96](https://github.com/xtr-dev/payload-feature-flags/issues/96)) ([0516d36](https://github.com/xtr-dev/payload-feature-flags/commit/0516d36f19374db26e8a0101f6e8f1e4aa0f6554))
- keep the dashboard's table on the page while the list of flags loads ([#94](https://github.com/xtr-dev/payload-feature-flags/issues/94)) ([f778c51](https://github.com/xtr-dev/payload-feature-flags/commit/f778c514dd61ed480181ac42c698f550f5943ba0))
- use colours Payload defines on the dashboard and align its heading with the list views ([#93](https://github.com/xtr-dev/payload-feature-flags/issues/93)) ([774d1a7](https://github.com/xtr-dev/payload-feature-flags/commit/774d1a7bfbc2be3a57fb6f023f5efb8b302536eb))
- render the feature flags dashboard inside the admin template ([#92](https://github.com/xtr-dev/payload-feature-flags/issues/92)) ([449959c](https://github.com/xtr-dev/payload-feature-flags/commit/449959ca2fba344cc806fd61b01e2dd6fce7e023))
- save the dashboard's Rollout % on Enter or blur, and fix its hydration error ([#91](https://github.com/xtr-dev/payload-feature-flags/issues/91)) ([3ec8dab](https://github.com/xtr-dev/payload-feature-flags/commit/3ec8dab0bad962b9b2698e2e40b8c597737e1cc6))

### Other
- name the 0.6.0 section in the upgrade guide ([#97](https://github.com/xtr-dev/payload-feature-flags/issues/97)) ([31337fd](https://github.com/xtr-dev/payload-feature-flags/commit/31337fdbcd7719b191e44d4e91a481142962147c))

## [0.5.0](https://github.com/xtr-dev/payload-feature-flags/compare/v0.4.3...v0.5.0) - 2026-12-12

### Breaking
- remove the exported types PayloadID and FeatureFlagsCustomConfig ([#89](https://github.com/xtr-dev/payload-feature-flags/issues/89)) ([801856d](https://github.com/xtr-dev/payload-feature-flags/commit/801856df8e748cd846c408132fa670a67d020c11))

### Other
- name the 0.5.0 section in the upgrade guide ([#90](https://github.com/xtr-dev/payload-feature-flags/issues/90)) ([e203ae1](https://github.com/xtr-dev/payload-feature-flags/commit/e203ae18eee1bf7d676431b4d3521dcbf8d08827))
- remove the template's example Playwright test ([#88](https://github.com/xtr-dev/payload-feature-flags/issues/88)) ([2c5b9c8](https://github.com/xtr-dev/payload-feature-flags/commit/2c5b9c8b312894780bbe6f591024f7d83416f61a))
- add knip, drop unused code and template leftovers ([#86](https://github.com/xtr-dev/payload-feature-flags/issues/86)) ([4c47fc6](https://github.com/xtr-dev/payload-feature-flags/commit/4c47fc638083056b87ab0d31d876504e6d22f83e))

## [0.4.3](https://github.com/xtr-dev/payload-feature-flags/compare/v0.4.2...v0.4.3) - 2026-12-12

### Fixes
- log nothing when a flag is saved outside a Next.js request, and one warning for other cache failures ([#84](https://github.com/xtr-dev/payload-feature-flags/issues/84)) ([60cb9c6](https://github.com/xtr-dev/payload-feature-flags/commit/60cb9c66a209c656c7a4e90795d9f389f12e4cae))

### Other
- name the 0.4.3 section in the upgrade guide ([#85](https://github.com/xtr-dev/payload-feature-flags/issues/85)) ([f183d82](https://github.com/xtr-dev/payload-feature-flags/commit/f183d82273abc5794e27f431bb8ed1c37c7fc567))
- fix the empty userId claim and unresolved references in the README ([#83](https://github.com/xtr-dev/payload-feature-flags/issues/83)) ([980c3a4](https://github.com/xtr-dev/payload-feature-flags/commit/980c3a466a7adee7b1902fbd708f96c3d0bc07d2))
- link the docs badge to plugins.xtr.dev ([#82](https://github.com/xtr-dev/payload-feature-flags/issues/82)) ([18e3519](https://github.com/xtr-dev/payload-feature-flags/commit/18e351924e7831e28fdf2258e0a29d2fd510af74))

## [0.4.2](https://github.com/xtr-dev/payload-feature-flags/compare/v0.4.1...v0.4.2) - 2026-12-11

### Other
- add the MIT LICENSE file, copyright xtr.dev ([#81](https://github.com/xtr-dev/payload-feature-flags/issues/81)) ([54fd1b1](https://github.com/xtr-dev/payload-feature-flags/commit/54fd1b1ca93b9a48efc2f377d9a6cdd2615a6efa))
- title the README "Payload Feature Flags" ([#80](https://github.com/xtr-dev/payload-feature-flags/issues/80)) ([72b6480](https://github.com/xtr-dev/payload-feature-flags/commit/72b6480bd73c24f14c447c5a9410412b0330ea3e))
- README logo, badges and screenshots ([#79](https://github.com/xtr-dev/payload-feature-flags/issues/79)) ([04e2557](https://github.com/xtr-dev/payload-feature-flags/commit/04e2557d4d66093f261881d6ab5c759330ac5838))

## [0.4.1](https://github.com/xtr-dev/payload-feature-flags/compare/v0.4.0...v0.4.1) - 2026-12-11

### Fixes
- a non-numeric rollout percentage no longer puts every user in the rollout ([#75](https://github.com/xtr-dev/payload-feature-flags/issues/75)) ([650f5ef](https://github.com/xtr-dev/payload-feature-flags/commit/650f5ef38d8006478ebcd934fc7d1a1459aff228))

### Other
- name the upgrade notes for 0.4.1 ([#78](https://github.com/xtr-dev/payload-feature-flags/issues/78)) ([41be78f](https://github.com/xtr-dev/payload-feature-flags/commit/41be78f209dbc148b8f40dfbd566ef008d5c8057))
- move the rollout percentage upgrade notes out of the 0.4.0 entry ([#77](https://github.com/xtr-dev/payload-feature-flags/issues/77)) ([2e49f52](https://github.com/xtr-dev/payload-feature-flags/commit/2e49f529e5539777ab62aa655e3bd824e40bc2af))
- answer the last review stops in the README and move hook and type details to docs pages ([#76](https://github.com/xtr-dev/payload-feature-flags/issues/76)) ([6f4d92c](https://github.com/xtr-dev/payload-feature-flags/commit/6f4d92cff093a74bed192b08ddcadd83373c2a19))

## [0.4.0](https://github.com/xtr-dev/payload-feature-flags/compare/v0.3.0...v0.4.0) - 2026-12-11

### Breaking
- limit creating, changing and deleting flags to admin users by default ([#72](https://github.com/xtr-dev/payload-feature-flags/issues/72)) ([a72d50c](https://github.com/xtr-dev/payload-feature-flags/commit/a72d50cbf11cbdf22bc0efc3e9df19b147403249))

### Fixes
- refetch client hooks on argument change, encode flag names, validate variant weights ([#71](https://github.com/xtr-dev/payload-feature-flags/issues/71)) ([6b470a9](https://github.com/xtr-dev/payload-feature-flags/commit/6b470a9cd9641bdfe5b985b95be80c0d3e925d07))
- **dev:** make the demo app type-check and build ([#69](https://github.com/xtr-dev/payload-feature-flags/issues/69)) ([2958f6e](https://github.com/xtr-dev/payload-feature-flags/commit/2958f6e59838733c6b67e86330c2ae578e225f3f))

### Other
- define terms before use, reorder the rollout walkthrough and move cache and hook details to docs/ ([#74](https://github.com/xtr-dev/payload-feature-flags/issues/74)) ([dd37b58](https://github.com/xtr-dev/payload-feature-flags/commit/dd37b582fa913e8493fae9715c59865353031a64))
- add a rollout walkthrough, a hook behaviour table and printed types to the README ([#73](https://github.com/xtr-dev/payload-feature-flags/issues/73)) ([f990f89](https://github.com/xtr-dev/payload-feature-flags/commit/f990f8922d08d54c0d2eeadf25a85d73deae3292))
- rewrite the README around evaluation rules, access defaults and a verified quick start ([#70](https://github.com/xtr-dev/payload-feature-flags/issues/70)) ([9a785ad](https://github.com/xtr-dev/payload-feature-flags/commit/9a785ad0deab46357226cac72b2301a86c631b2f))

## [0.3.0](https://github.com/xtr-dev/payload-feature-flags/compare/v0.2.1...v0.3.0) - 2026-11-27

### Breaking
- **types:** make the root FeatureFlag type match what helpers return and add FeatureFlagDocument ([#67](https://github.com/xtr-dev/payload-feature-flags/issues/67)) ([ed3fd3d](https://github.com/xtr-dev/payload-feature-flags/commit/ed3fd3da0e0acb62918cbc0dc7d46cb2749490f2))

### Other
- move the dev environment to Next 16.4 and Payload 3.94 ([#68](https://github.com/xtr-dev/payload-feature-flags/issues/68)) ([0aa1444](https://github.com/xtr-dev/payload-feature-flags/commit/0aa1444b209f3304e6fe550671c34b5f0751094f))
- replace the pre-release warning with a short v0.x note ([#66](https://github.com/xtr-dev/payload-feature-flags/issues/66)) ([961f667](https://github.com/xtr-dev/payload-feature-flags/commit/961f66739524c16b003c8d35106702061914d475))

## [0.2.1](https://github.com/xtr-dev/payload-feature-flags/compare/v0.2.0...v0.2.1) - 2026-11-27

### Fixes
- **views:** show a 0% rollout as partial in the admin dashboard ([#65](https://github.com/xtr-dev/payload-feature-flags/issues/65)) ([df51a07](https://github.com/xtr-dev/payload-feature-flags/commit/df51a075b4fe0f4f3550c50b6c3cd8ea66883554))
- **client:** return description and tags from client feature flag hooks ([#43](https://github.com/xtr-dev/payload-feature-flags/issues/43)) ([3bd6b62](https://github.com/xtr-dev/payload-feature-flags/commit/3bd6b6294a8fe760ddc82c62285b67c6b0e5b51b))

### Other
- audit README and docs for accuracy and brevity ([#64](https://github.com/xtr-dev/payload-feature-flags/issues/64)) ([377f7ab](https://github.com/xtr-dev/payload-feature-flags/commit/377f7ab515d73e35bc14a77cd319410c15d00ab8))
- run checks on pull requests ([#63](https://github.com/xtr-dev/payload-feature-flags/issues/63)) ([c0b0007](https://github.com/xtr-dev/payload-feature-flags/commit/c0b00076acf17ed9752c2860ccc436e7d00469aa))
- **lint:** lint TypeScript sources and fix the findings ([#62](https://github.com/xtr-dev/payload-feature-flags/issues/62)) ([4713b10](https://github.com/xtr-dev/payload-feature-flags/commit/4713b10dbc4c48b7fa11b9eca1b66ac27838a700))
- bump Payload to 3.90, Next to 15.4.11 and refresh dev dependencies ([#59](https://github.com/xtr-dev/payload-feature-flags/issues/59)) ([208061c](https://github.com/xtr-dev/payload-feature-flags/commit/208061c39022760dd003dfafd736c95588303ca2))
- remove unused devDependencies and the stale package-lock.json ([#58](https://github.com/xtr-dev/payload-feature-flags/issues/58)) ([67222d5](https://github.com/xtr-dev/payload-feature-flags/commit/67222d589c8dee715f8384eaf0241d76981fe04c))
- require Payload 3.56, fix troubleshooting and versioning notes in README ([#28](https://github.com/xtr-dev/payload-feature-flags/issues/28)) ([7b06609](https://github.com/xtr-dev/payload-feature-flags/commit/7b06609f38107922f0d52d41803f22d581838800))
- fix the collectionOverrides spec import after moving it to dev/ ([#57](https://github.com/xtr-dev/payload-feature-flags/issues/57)) ([99c58a1](https://github.com/xtr-dev/payload-feature-flags/commit/99c58a1fd7633b1d7d926dd58d67dab70acbebba))
- cover collectionOverrides pass-through ([#39](https://github.com/xtr-dev/payload-feature-flags/issues/39)) ([cc43f81](https://github.com/xtr-dev/payload-feature-flags/commit/cc43f81eab37270ee2887242d53cb6013fa65f25))
- check flag name is required and unique and enabled is required ([#38](https://github.com/xtr-dev/payload-feature-flags/issues/38)) ([d530ce6](https://github.com/xtr-dev/payload-feature-flags/commit/d530ce67b4cfad04ad5beb2e778f0152eb4029bd))
- check the plugin preserves host collections, views and endpoints ([#37](https://github.com/xtr-dev/payload-feature-flags/issues/37)) ([48cb0b7](https://github.com/xtr-dev/payload-feature-flags/commit/48cb0b7fa4a6d44afbfcb3499faf845b7ea31037))

## [0.2.0](https://github.com/xtr-dev/payload-feature-flags/compare/v0.1.0...v0.2.0) - 2026-11-26

### Breaking
- bucket rollouts and variants per flag and treat rolloutPercentage 0 as nobody ([#54](https://github.com/xtr-dev/payload-feature-flags/issues/54)) ([e74fbe5](https://github.com/xtr-dev/payload-feature-flags/commit/e74fbe548ab90a0012bcf5728df09203ff897a65))

### Fixes
- **views:** render /admin/feature-flags-overview as a root view (Payload 3.56 to 3.94) ([#40](https://github.com/xtr-dev/payload-feature-flags/issues/40)) ([3096620](https://github.com/xtr-dev/payload-feature-flags/commit/3096620ad9ecca1ed2ed16b1b73682951344b4db))
- **cache:** pass an immediate-expiry profile to revalidateTag ([#55](https://github.com/xtr-dev/payload-feature-flags/issues/55)) ([418f163](https://github.com/xtr-dev/payload-feature-flags/commit/418f1638ee3d5fe958729a946d8109cfd62584af))

### Other
- **lint:** add @eslint/js so pnpm lint runs ([#56](https://github.com/xtr-dev/payload-feature-flags/issues/56)) ([bc18625](https://github.com/xtr-dev/payload-feature-flags/commit/bc1862515f7983e7b66ce380d032a9560bd52d52))

## [0.1.0] - 2026-11-25

### Fixes
- align React peer dependency floor ([7ff2cd9](https://github.com/xtr-dev/payload-feature-flags/commit/7ff2cd92f99bbbae9a467f23e31255dd1ff19e14))
- declare runtime peer dependencies ([01dfa5f](https://github.com/xtr-dev/payload-feature-flags/commit/01dfa5f5d4a18e187158ff9765846fd3ffd097ab))

### Other
- **package:** declare the repository for npm trusted publishing ([#53](https://github.com/xtr-dev/payload-feature-flags/issues/53)) ([b15670d](https://github.com/xtr-dev/payload-feature-flags/commit/b15670df2399699154d8db9d73cd1e11c3b9ad25))
- make pnpm test run the Vitest suite instead of exit 0 ([#23](https://github.com/xtr-dev/payload-feature-flags/issues/23)) ([86fe535](https://github.com/xtr-dev/payload-feature-flags/commit/86fe535529058464865de58c63c9638c80298675))
- release through the shared workflow with xtr-dev/changelog ([#51](https://github.com/xtr-dev/payload-feature-flags/issues/51)) ([251e2cf](https://github.com/xtr-dev/payload-feature-flags/commit/251e2cfe06de475d79c9b9800ebca100e37d8522))
- check the version only when a PR releases ([#44](https://github.com/xtr-dev/payload-feature-flags/issues/44)) ([1b4b729](https://github.com/xtr-dev/payload-feature-flags/commit/1b4b7296bdfa42404e3ba6350533cd580d00ada5))
