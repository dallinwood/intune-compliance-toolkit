# Multi-platform Generate run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one Generate wizard run build for several platforms at once (OR), with one combined review list, per-platform include choices, a per-platform resource breakdown, and per-platform folders in the zip.

**Architecture:** The wizard stores `platforms: string[]`. Scope resolution works over the set of chosen platform groups in one pass, so each rule is one `ScopedRule` that records, per platform it is on, which outputs it can generate and whether it is included there. Download planning stays per platform (each platform gets its own `GeneratorContext` and `DownloadPlan`), and the review step and zip combine those plans.

**Tech Stack:** React 19 + TypeScript, zustand persist, Vitest, Playwright, Bun (`webui/`).

**Spec:** `docs/superpowers/specs/2026-12-11-multi-platform-generate-design.md`

## Global Constraints

- Platforms join by OR: a rule is in the run when it is on **any** chosen platform; never require all.
- Every rule is listed once on review, never once per platform.
- Blocking is per output, never per platform: an output that no chosen platform supports blocks; an output that at least one chosen platform supports never blocks.
- A platform that supports none of the chosen outputs builds nothing and the breakdown says exactly: `Nothing to build for the chosen outputs`.
- With one platform chosen, the zip's file list and contents are byte-for-byte what they are today.
- With several platforms, each platform's files go under `<fileSafe(group.label, '-')>/`; `manual-attestation` and `supporting-checks` reports appear once at the zip root covering all platforms.
- No source names or OS ids in code decide behaviour (standing rule); the macOS compliance guide keys on `group.intunePlatform === 'macos'`.
- Per-rule choices (`ruleOverrides`, `includeAllVersionsRuleIds`, `includeUserSettingRuleIds`) are keyed by `rulePlatformKey(ruleId, platformId)` = `` `${platformId}:${ruleId}` ``.
- Never use the em dash character anywhere (code, copy, docs).
- Commits: `type: summary` subject, no `Co-Authored-By` or AI attribution lines; push after each commit.
- Typecheck `node_modules/.bin/tsc.exe -b`, lint `bun run lint`, unit `bun run test` (Vitest), all from `webui/`.
- Subagents never start or stop a dev server; the shared one is at `PLAYWRIGHT_BASE_URL=http://localhost:5199`.
- After each task, append a line to this plan's `## Progress log`.

## Review Focus

1. A saved version-3 wizard state (`platform: 'macos'`, `ruleOverrides` keyed by bare rule id) restores as `platforms: ['macos']` with every choice re-keyed to `macos:<ruleId>`; `platform: null` restores as `[]` and drops the bare-keyed choices. (Task 1 test.)
2. Unticking one of two platforms keeps the other platform's rule choices; unticking the last platform or last output prunes nothing. (Task 1 test.)
3. A manual control supported by a macOS rule and a Windows rule appears once in `manual-attestation`, listing both supporters. (Task 3 test.)
4. The Platform filter combines with the notes filter (both must match), and a row's warning count still covers every platform. (Task 5 test.)
5. Leaving a rule out on one platform does not leave it out on another, and the left-out platform's notes do not mark the row "not in the download" when it is still built on the other platform. (Task 5 test.)

---

### Task 1: Platform set in wizard state

**Files:**
- Modify: `webui/src/logic/platformGroups.ts`, `webui/src/logic/generate/wizardState.ts`, `webui/src/logic/generate/registry.ts`, `webui/src/state/generateWizardStore.ts`, `webui/src/state/useChosenPlatformGroup.ts` (rename to `useChosenPlatformGroups.ts`), callers of the renamed hook and of `choosePlatform`
- Test: `webui/src/logic/generate/wizardState.test.ts`, `webui/src/logic/generate/registry.test.ts`, new `webui/src/state/generateWizardStore.test.ts`

**Interfaces:**
- Produces:
  - `rulePlatformKey(ruleId: string, platformId: string): string` in `platformGroups.ts`.
  - `chosenGroupsOfRow(row: RuleRow, groups: readonly PlatformGroup[]): PlatformGroup[]` in `platformGroups.ts` (groups the row is on, in the given order).
  - `WizardChoices.platforms: GeneratePlatformId[]` (replaces `platform`), kept in `_platforms.json` order.
  - `togglePlatform(choices, platformId): WizardChoices` (replaces `choosePlatform`).
  - `setRuleOverride(choices, key, override)`, `setIncludeAllVersions(choices, key, include)`, `setIncludeUserSettings(choices, key, include)`: same as today but the `ruleId` parameter is now a `rulePlatformKey`.
  - `NormalizeContext.scopeRuleIds` becomes `scopeRuleKeys: ReadonlySet<string>` (rule-platform keys).
  - `unsupportedOutputs(outputs: readonly GenerateOutput[], platformIds: readonly GeneratePlatformId[]): GenerateOutput[]` in `registry.ts`: chosen outputs no chosen platform supports.
  - `useChosenPlatformGroups(): PlatformGroup[]`.
  - Store `version: 4` with a `migrate` from 3.

- [ ] **Step 1: Write failing tests**
  - `togglePlatform` adds and removes ids and keeps `_platforms.json` order (`['windows']` + toggle `macos` gives `['macos','windows']` with the test fixture order macos, windows).
  - `normalizeChoices` drops platform ids the platforms file no longer lists, but no longer drops a listed platform because of the chosen outputs.
  - Review Focus 2: with `platforms: ['macos','windows']`, overrides `{ 'macos:r1': 'exclude', 'windows:r2': 'exclude' }` and `scopeRuleKeys` holding only `windows:r2` after unticking macOS, `windows:r2` is kept; with `platforms: []` or `outputs: []` nothing is pruned.
  - `unsupportedOutputs(['compliance','remediation'], ['macos'])` is `['remediation']`; with `['macos','windows']` it is `[]`.
  - Review Focus 1: the store's `migrate(v3State, 3)` returns `platforms: ['macos']`, `ruleOverrides: { 'macos:r1': 'exclude' }`, `includeAllVersionsRuleIds: ['macos:r2']`; with `platform: null` it returns `platforms: []` and empty choice lists.
- [ ] **Step 2: Run** `bun run test -- wizardState registry generateWizardStore`, expect FAIL.
- [ ] **Step 3: Implement** the interfaces above. Callers outside these files keep compiling and behave as today for a single chosen platform: where a caller still needs one platform until Tasks 2 to 5 change it, use the first entry of `platforms` (or null when empty), and list each such stopgap in this task's progress log line so the later task removes it; no TODO comments in code. Rule-choice callers wrap ids with `rulePlatformKey(ruleId, <that platform>)`; generator contexts strip the prefix back to rule ids for their own platform.
- [ ] **Step 4: Run** tests, `tsc -b`, lint; expect PASS/clean.
- [ ] **Step 5: Commit** `feat: store several chosen platforms and key rule choices per platform`, push, log.

### Task 2: Scope and framework list over a platform set

**Files:**
- Modify: `webui/src/logic/generate/scope.ts`, `webui/src/logic/generate/frameworkCatalog.ts`, `webui/src/logic/generate/valueStep.ts`, `webui/src/views/GenerateView.tsx` (inputs only)
- Test: `webui/src/logic/generate/scope.test.ts`, `frameworkCatalog.test.ts`, `valueStep.test.ts`

**Interfaces:**
- Consumes: Task 1 `rulePlatformKey`, `chosenGroupsOfRow`, `platforms`.
- Produces:
  - `ScopeInput.platforms: readonly GeneratePlatformId[]` (replaces `platform`; must be non-empty).
  - `ScopedRule` gains `platforms: { platformId: string; outputs: GenerateOutput[]; included: boolean }[]` (one entry per chosen platform the rule can generate on, in platform order). Existing `outputs` becomes the union and `included` becomes "included on at least one platform".
  - `CannotGenerateRule` gains `platformIds: string[]` (the chosen platforms the row is on); its reason names those platforms' labels joined as today.
  - `overrideForInclusion` unchanged; callers key the result per platform.
  - `frameworkOptions(rows, sources, platforms: readonly PlatformGroup[], vocabularyIndex)`: a source is a platform framework when it has a rule on any of the groups; each source listed once.
  - `valueRuleEntries(rules, selections, platformOfRule: (ruleId: string) => PlatformGroup | undefined)`.
  - `firstChosenGroupOfRow(row, groups): PlatformGroup | undefined` (exported from `platformGroups.ts`) for the values step.

- [ ] **Step 1: Write failing tests** (fixtures: one macOS-only row `m1`, one Windows-only row `w1`, one row on both `b1`, one untargeted manual ISM anchor `a1` supported by `m1` and `w1`):
  - OR semantics: frameworks mode over a source holding `m1` and `w1` with `platforms: ['macos','windows']` scopes both; with `['windows']` only `w1`.
  - `b1` yields one `ScopedRule` with two `platforms` entries; override `macos:b1 = exclude` gives `platforms[0].included === false`, `platforms[1].included === true`, `included === true`.
  - Outputs per platform: with outputs `['compliance','remediation']`, `m1`'s macOS entry has `['compliance']` only and `w1`'s Windows entry has both; `m1` is not in `cannotGenerate`.
  - `a1` appears once in `anchorIds`, and both `m1` and `w1` list it in `supports`.
  - `frameworkOptions` with both groups lists a source carrying macOS and Windows rules once, as `kind: 'platform'`.
  - `frameworkRuleCount` with both platforms counts the union (a source with 3 macOS and 4 Windows generatable rules gives 7).
- [ ] **Step 2: Run** `bun run test -- scope frameworkCatalog valueStep`, expect FAIL.
- [ ] **Step 3: Implement.** Per row, compute the chosen groups it is on and the generatable outputs per group; a row is a seed/supporter when any group has outputs; per-platform `included` uses `ruleOverrides[rulePlatformKey(ruleId, platformId)]` falling back to the linked-group default. Counts count rules (not rule-platform pairs). `GenerateView` passes the chosen platforms through.
- [ ] **Step 4: Run** tests, `tsc -b`, lint.
- [ ] **Step 5: Commit** `feat: resolve the Generate scope across every chosen platform`, push, log.

### Task 3: Per-platform download plans, resource counts and the combined zip

**Files:**
- Modify: `webui/src/logic/generate/downloadPlan.ts`, `webui/src/logic/generate/registry.ts`, `macosCompliance.ts`, `windowsCompliance.ts`, `windowsRemediation.ts`, `webui/src/logic/bundleFiles.ts`
- Test: `downloadPlan.test.ts`, `registry.test.ts`

**Interfaces:**
- Consumes: Task 2 `ScopedRule.platforms`.
- Produces:
  - `planDownload(input)` unchanged in shape but plans only the scoped rules whose `platforms` entry for `input.platform` is included, using that entry's outputs.
  - `DownloadPlan` replaces `supportingChecksMarkdown` with `supportingChecks: { included: SupportingCheckReportEntry[]; excluded: SupportingCheckReportEntry[] }`.
  - `Generator.countResources(rules: GeneratableRule[], context: GeneratorContext): number`: compliance = number of packed chunks; remediation = `countRemediationPackages`.
  - `interface PlatformRun { group: PlatformGroup; context: GeneratorContext; plan: DownloadPlan }`.
  - `runDownloadFiles(runs: readonly PlatformRun[]): BundleFile[]`: one run gives exactly today's `downloadFiles` output; several prefix each run's output files with `fileSafe(group.label, '-') + '/'` and add the shared reports once at the root, built from manual entries merged by control id (supporter ids unioned and sorted as today) and supporting-check entries deduplicated by rule id.
  - `resourceBreakdown(runs: readonly PlatformRun[], outputs: readonly GenerateOutput[]): { platformId: string; label: string; items: { output: GenerateOutput; count: number }[] }[]`: items only for outputs the platform builds at least one resource for; empty `items` means "Nothing to build for the chosen outputs".

- [ ] **Step 1: Write failing tests**
  - Single run: `runDownloadFiles([run])` deep-equals the current `downloadFiles(plan, context)` output for an existing macOS fixture and an existing Windows fixture.
  - Two runs: every output file path starts with `macOS/` or `Windows/`; `manual-attestation` path has no folder and appears once.
  - Review Focus 3: anchor `a1` supported by `m1` (macOS run) and `w1` (Windows run) appears once in the merged attestation with supporters `[m1, w1]` in upstream-id order.
  - `planDownload` for `platform: 'macos'` ignores a rule whose macOS entry is not included even when its Windows entry is.
  - `countResources`: a Windows fixture of 150 rules in one section gives 2 compliance policies; per-rule remediation of 3 rules gives 3.
  - `resourceBreakdown` for macOS with outputs `['remediation']` only returns `items: []`.
- [ ] **Step 2: Run** `bun run test -- downloadPlan registry`, expect FAIL.
- [ ] **Step 3: Implement.** Keep `downloadFiles` as the single-run builder `runDownloadFiles` calls.
- [ ] **Step 4: Run** tests, `tsc -b`, lint.
- [ ] **Step 5: Commit** `feat: plan downloads per platform and combine them into one zip`, push, log.

### Task 4: Choose several platforms on step 1, next to the outputs

User decision 2026-12-11: platforms move from "What to cover" to step 1 ("What to create"), so the unsupported-output warning sits next to both choices.

**Files:**
- Modify: `webui/src/components/generateWizard/OutputsStep.tsx`, `webui/src/components/generateWizard/CoverStep.tsx` (remove the platform cards), `webui/src/views/GenerateView.tsx`, `webui/src/components/generateWizard/ValuesStep.tsx`, `webui/src/logic/generate/wizardState.ts` (`StepCompletion`)
- Test: `wizardState.test.ts`, `webui/e2e/` generate spec (Playwright)

**Interfaces:**
- Consumes: Task 1 `togglePlatform`, `unsupportedOutputs`, `useChosenPlatformGroups`; Task 2 inputs.
- Produces: `OutputsStepProps.platforms: GeneratePlatformId[]`, `onTogglePlatform(platformId)`; `StepCompletion.outputsChosen` now means "at least one platform, at least one output, and `unsupportedOutputs(outputs, platforms)` is empty".

- [ ] **Step 1: Update tests first.** Vitest: `stepStates` keeps step 2 locked when no platform is chosen, or when an output is unsupported by every chosen platform. E2E: on step 1 tick macOS and Windows (multi-select, keyboard reachable, checked state exposed with the same semantics as the output cards), tick Compliance policies, continue, choose ISM, and see a rule count covering both; with macOS alone and Remediation scripts ticked, the warning shows and Next is disabled; step 2 no longer shows platform cards.
- [ ] **Step 2: Implement.**
  - Step 1 shows a `Platform` group (multi-select cards, every listed platform selectable) above the outputs. Output cards keep their per-platform pills; pills of platforms not chosen are dimmed once any platform is chosen.
  - When `unsupportedOutputs` is non-empty, a line under the outputs reads `<Output label> can't be built for <chosen platform labels joined with " or ">. Choose a platform that supports it, or untick it.` (e.g. `Remediation scripts can't be built for macOS. Choose a platform that supports it, or untick it.`), and Next is disabled.
  - Step 2 loses the platform cards; its helper text that referred to choosing a platform now reads `Rules that can be checked automatically on any chosen platform are included.`
  - `GenerateView` builds frameworks, counts, scope and values from all chosen platforms; the values step uses `firstChosenGroupOfRow`; `coveredVersions` is passed on as the full per-platform map.
- [ ] **Step 3: Run** Vitest, `tsc -b`, lint, then `bun run test:e2e` against the shared server, and screenshots of step 1 and step 2 at 375px and 1280px with both platforms ticked and with the warning showing; read them.
- [ ] **Step 4: Commit** `feat: choose several platforms on the first Generate step`, push, log.

### Task 5: One combined review list with per-platform choices

**Files:**
- Modify: `webui/src/components/generateWizard/ReviewStep.tsx`, `ScopeGroupPanel.tsx`, `ChecksStatusLine.tsx`, `ReviewRuleWindow.tsx`, `RuleNoteIcon.tsx`, `webui/src/logic/generate/ruleNotes.ts`
- Create: `webui/src/logic/generate/reviewRows.ts` (pure merging of per-platform results into rows) + `reviewRows.test.ts`

**Interfaces:**
- Consumes: Task 2 `ScopedRule.platforms`, Task 3 `PlatformRun`, `planDownload`.
- Produces:
  - `ReviewStepProps.platforms: GeneratePlatformId[]` and `coveredVersionsByPlatform: Record<string, string[]>`.
  - Callbacks take the platform: `onSetRuleOverride(key, override)`, `onSetIncludeAllVersions(key, include)`, `onSetIncludeUserSettings(key, include)` with `key = rulePlatformKey(...)`.
  - `NotesFilter` gains a separate `platformFilter: GeneratePlatformId | 'all'` state (not a `NotesFilter` value).
  - `RuleNote` gains `platformId: string | null` (null for notes not tied to a platform).

- [ ] **Step 1: Write failing `reviewRows.test.ts` tests**
  - Notes from two platform plans for rule `b1` merge into one list; when the row is on more than one chosen platform each message is prefixed `<Label>: ` (e.g. `macOS: Left out: ...`); a single-platform row keeps today's text.
  - Review Focus 5: `b1` excluded on macOS and generated on Windows is not "not in the download".
  - Review Focus 4: a row matches the combined filter only when both the notes filter and the platform filter match.
- [ ] **Step 2: Run** `bun run test -- reviewRows`, expect FAIL.
- [ ] **Step 3: Implement.**
  - Build one `PlatformRun` per chosen platform that has any scoped rule; checks are built per run and merged by rule through `reviewRows.ts`.
  - Each row shows small platform pills when more than one platform is chosen.
  - A row on one chosen platform keeps the single checkbox; a row on several shows one labelled checkbox per platform (label = group label), each setting that platform's key. "Include for all macOS versions" and "Include anyway" act on the platform the note came from.
  - A `Platform` select (All plus each chosen platform label) sits beside the existing filter, shown only with more than one platform chosen.
  - The header shows one pill per chosen platform; the rule window lists the platforms the rule is generated for.
  - `showsMacosComplianceGuide` is true when any run's group has `intunePlatform === 'macos'` and that run generates compliance rules.
  - Download uses `runDownloadFiles(runs)`.
- [ ] **Step 4: Run** Vitest, `tsc -b`, lint, `bun run test:e2e`; extend the generate e2e spec with: both platforms + ISM shows one list with pills and the Platform filter narrowing it.
- [ ] **Step 5: Screenshots** of review at 375px and 1280px with both platforms; read them.
- [ ] **Step 6: Commit** `feat: review several platforms in one list with per-platform choices`, push, log.

### Task 6: Resource breakdown in the review side panel

**Files:**
- Modify: `webui/src/components/generateWizard/ReviewSidePanel.tsx`, `ReviewStep.tsx`
- Test: generate e2e spec

**Interfaces:**
- Consumes: Task 3 `resourceBreakdown`.

- [ ] **Step 1: Extend the e2e spec**: both platforms, outputs compliance + remediation; expanding "Resources by platform" shows a `Windows` group with remediation and compliance counts and a `macOS` group with a compliance count; with only Remediation scripts and both platforms, macOS shows `Nothing to build for the chosen outputs`.
- [ ] **Step 2: Implement** an expandable section titled `Resources by platform` (use the existing `disclosure-chevron` pattern; collapsed by default), one group per chosen platform in platform order, item text `<count> <compliance policy|compliance policies|remediation package|remediation packages>`. The existing 200-package warning stays on the remediation line, amber over 200.
- [ ] **Step 3: Run** Vitest, `tsc -b`, lint, `bun run test:e2e`; screenshots at 375px and 1280px with the section expanded; read them.
- [ ] **Step 4: Commit** `feat: show generated resources per platform on review`, push, log.

## Progress log

- 2026-12-11: Plan written from the approved design (`c61603be3`).
- 2026-12-11: Task 1 done: wizard state holds `platforms` (file order) with per-rule choices keyed `platform:rule`, `togglePlatform`, `unsupportedOutputs`, `useChosenPlatformGroups`, store v4 migration (`bff62c5e8` feat: store several chosen platforms and key rule choices per platform). Stopgaps to remove later: GenerateView derives one `platform` (first chosen) for scope, frameworks, counts, values, review and normalize's scopeRuleKeys (so other platforms' choices are pruned in the interim); it strips keys to bare ids for that platform and wraps the review/values setters with rulePlatformKey; CoverStep frameworks list uses that first platform; OdvFields and ValuesStep use `useChosenPlatformGroups()[0]`.
- 2026-12-11: Task 2 done: `resolveScope` takes `platforms` and gives each scoped rule a `platforms` entry (outputs and inclusion per platform, overrides keyed `platform:rule`); `cannotGenerate` rows carry `platformIds`; `frameworkOptions` and the counts cover every chosen platform; `valueRuleEntries` takes `platformOfRule` (GenerateView uses `firstChosenGroupOfRow`); normalize keeps every chosen platform's keys (`ddf97a10d` feat: resolve the Generate scope across every chosen platform). Remaining stopgaps: GenerateView passes ReviewStep a projection of the scope onto the first chosen platform (`scopeOnPlatform`, union counts kept) with overrides/include choices stripped to that platform (Tasks 3 and 5); the values step leaves a rule out on all its platforms at once; CoverStep names only the first platform on framework cards ("about N macOS rules" while N covers all) and ValuesStep/OdvFields still use `useChosenPlatformGroups()[0]` for ODV substitution and benchmark fill (Task 4).
- 2026-12-11: Task 3 done: `planDownload` plans only the rules included on its own platform with that platform's outputs; `DownloadPlan.supportingChecks` replaces the markdown string; `Generator.countResources`; `runDownloadFiles` (one run = today's files, several = per-platform folders plus merged root reports) and `resourceBreakdown` (`1e2f3ce91` feat: plan downloads per platform and combine them into one zip). ReviewStep still calls `downloadFiles` for the first platform until Task 5.
- 2026-12-11: Checkpoint review of Tasks 1-3 fixed: normalize keeps the rule choices of a chosen platform that builds nothing for the chosen outputs (linked-group pruning is skipped while any chosen platform is idle), the merged supporting-checks report never lists a rule as excluded when another platform includes it, the `scopeRuleKeysOf` builder is a tested pure function in `scope.ts`, and the merged-report tests use a real Windows run and assert the merged entries (`2622f598e` fix: keep per-platform choices and dedupe merged reports after the checkpoint review).
- 2026-12-11: Task 4 done: step 1 has a multi-select Platform group above the outputs (output pills of unchosen platforms dimmed), shows `<Output> can't be built for <platforms joined with " or ">` and disables Continue when `outputsStepComplete` fails; step 2 lost its platform cards and framework cards name every chosen platform; GenerateView passes all chosen platforms to CoverStep; ValuesStep and OdvFields use `firstChosenGroupOfRow` per rule through `usePlatformOfRule` (`f65115c36` feat: choose several platforms on the first Generate step). Remaining stopgap: GenerateView still gives ReviewStep a projection onto the first chosen platform, the first platform's overrides and `downloadFiles` for that platform only (Task 5); the values step still leaves a rule out on every platform at once.
- 2026-12-11: Task 5 done: ReviewStep takes the full scope, `platforms` and `coveredVersionsByPlatform`, builds one `PlatformRun` per chosen platform with a rule in the run, and merges them per rule through the new `reviewRows.ts` (notes and left-out reasons prefixed `<Label>: ` on rows on several platforms, `RuleNote.platformId`, a rule built on any platform is never "not in the download"); rows show platform pills, a rule on several platforms gets one labelled checkbox per platform, a `Platform` select (All plus each chosen platform) combines with the notes filter, the header shows one pill per platform, the rule window says `Generated for: ...`, and the zip uses `runDownloadFiles(runs)`. GenerateView's `scopeOnPlatform` stopgap and `overridesOnPlatform` are gone (`639faa473` feat: review several platforms in one list with per-platform choices). The combined review fetches about 700 rules for the ISM plus CIS Windows 11, which Chromium partly failed with `ERR_INSUFFICIENT_RESOURCES`; rule fetches are now capped at 48 in flight (`3e2a01998` fix: cap parallel rule fetches so large reviews load every rule). Remaining stopgap: the values step still leaves a rule out on every platform at once.
- 2026-12-11: Task 6 done: the review side panel has a collapsed 'Resources by platform' section listing, per chosen platform, its compliance policies and remediation packages (or 'Nothing to build for the chosen outputs'), from `resourceBreakdown`; the 200-package warning stays on the remediation line (`c5899b5ba` feat: show generated resources per platform on review).
- 2026-12-11: Final review fixes: step 1 no longer shows the broken "can't be built for ." alert while no platform is chosen (I1), `OutputsStep` receives the filtered chosen platform ids so a stored platform the platforms file no longer lists cannot crash step 1 (I2), and the merged attestation and supporting-checks reports are sorted by upstream rule id with a keep-first dedupe instead of first-run or last-occurrence order (parked checkpoint M2). Two e2e tests cover I1 and I2; two Vitest tests cover the ordering. All three fixes landed in one commit (`9b250d0c5` fix: show no unsupported-output warning before a platform is chosen, and survive a stale stored platform).
