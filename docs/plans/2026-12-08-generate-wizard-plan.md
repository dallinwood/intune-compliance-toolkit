# Generate Wizard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Review & generate sub-screen with a full-page Generate wizard (outputs, coverage, conditional values, review) that resolves automatable rules from chosen frameworks or the hand-picked selection, through a generator registry that today holds only the macOS compliance generator.

**Architecture:** Pure logic under `webui/src/logic/generate/` (platforms and generator registry, framework catalog, scope resolver, wizard state reducers, values step, download plan), bound to a persisted zustand store, rendered by a new `generate` view with one component per step under `webui/src/components/generateWizard/`. The resolver reuses the mapping walk in `logic/indirectMappings.ts`; the macOS compliance generator wraps the existing `classifyRule` / `packChunks` / bundle-file code unchanged.

**Tech Stack:** React 19 + TypeScript, Tailwind + shadcn components, zustand (`persist`), Vitest (node env, `logic/**` only), Playwright e2e. Bun for scripts; `bun run test:e2e` runs on Node.

**Spec:** `docs/superpowers/specs/2026-12-08-generate-wizard-design.md` (mockups in `docs/superpowers/specs/2026-12-08-generate-wizard-mockups/`). Read both before any task.

## Global Constraints

- Platforms offered: macOS (`mscp`) and Windows 11 (`lockdown_cis_windows11`) only. Linux and Windows Server sources never appear in Generate.
- Outputs: `compliance`, `configuration`, `remediation`. Only `compliance` + `macos` has a generator in this project. Every Unsupported state is derived from the registry, never hard-coded in a component.
- Unsupported things are greyed out and not selectable (outputs, platforms, framework cards that resolve to 0 rules).
- Default mapping: `supports` links only; "Also follow related rules" is off by default; a path may contain at most one `related` hop.
- Direct supporters and every linked framework are on by default in both modes.
- The wizard never adds or removes rules in `useSelectionStore`; it only writes organisation values through `setOdvValue` / `clearOdvValue`.
- A missing organisation value never blocks the whole download: that rule is left out and flagged "Needs a value".
- Zip layout of the macOS compliance bundle is unchanged (files at the zip root, same names).
- `supportingChecksStore` stays for the coverage views; Generate stops reading it. Export/Import unchanged.
- Copy uses "organisation" (Australian spelling) in new UI text, matching the mockups; no em dashes anywhere.
- Code style: full descriptive names, no single-letter variables, comments only for a non-obvious why (user CLAUDE.md).
- Commits: `type: summary` subject, no `Co-Authored-By` or AI attribution lines; push after each commit (branch is not `main`).
- The coordinating session owns the dev server (`bun run dev -- --port 5199 --strictPort` from `webui/`); subagents use `PLAYWRIGHT_BASE_URL=http://localhost:5199` and never start or stop it.
- Every task that changes rendering: run the relevant e2e spec and take screenshots at ~375px and ~1280px, and look at them with the Read tool.

## Review Focus

1. **Changing platform or outputs after making choices** - benchmarks not offered on the new platform are dropped, rule overrides for rules no longer in scope are pruned, and the step 2 count never shows rules from the old platform. Test: Task 4 `prunes benchmarks and overrides after a platform change`.
2. **A rule reachable several ways** (directly from one chosen framework, and through a linked framework from another anchor) - it appears once, in its strongest placement, and unticking it removes it everywhere. Test: Task 3 `places a rule reached directly and through a linked framework once, as primary`.
3. **Turning a linked framework off then on** - per-rule overrides made inside it come back. Test: Task 3 `keeps rule overrides while a linked group is switched off`.
4. **"My selected rules" with nothing selected** (fresh install, or every saved selection stale) - the mode is disabled with a hint, and a persisted `selected` mode falls back to `frameworks`. Test: Task 4 `falls back to frameworks mode when the selection is empty`.
5. **A run where every generatable rule still needs a value, or only manual controls remain** - Download stays enabled and produces a zip with the manual-attestation checklist; rules needing values are listed, not silently dropped. Test: Task 8 `leaves rules needing a value out without blocking` and `builds a checklist-only download`.

---

### Task 1: Platforms and generator registry

**Files:**
- Create: `webui/src/logic/generate/platforms.ts`
- Create: `webui/src/logic/generate/registry.ts`
- Create: `webui/src/logic/generate/macosCompliance.ts`
- Modify: `webui/src/logic/bundleFiles.ts` (split chunk files from shared reports)
- Test: `webui/src/logic/generate/registry.test.ts`, existing `webui/src/logic/bundleFiles.test.ts` (if present) must still pass

**Interfaces:**
- Produces:
  - `type GenerateOutput = 'compliance' | 'configuration' | 'remediation'`; `GENERATE_OUTPUTS: readonly GenerateOutput[]` in that order.
  - `type GeneratePlatformId = 'macos' | 'windows'`; `interface GeneratePlatform { id: GeneratePlatformId; label: string; target: string; sourceNames: readonly string[] }`; `GENERATE_PLATFORMS` = `[{ id: 'macos', label: 'macOS', target: 'macOS', sourceNames: ['mscp'] }, { id: 'windows', label: 'Windows 11', target: 'Windows', sourceNames: ['lockdown_cis_windows11'] }]`; `platformById(id): GeneratePlatform`; `isRowOnPlatform(row: RuleRow, platform: GeneratePlatform): boolean` (source name in `sourceNames`).
  - `interface GeneratorContext { coveredVersions: string[]; vocabularyIndex: VocabularyIndex; sources: ManifestSource[] }`
  - `interface Generator { output: GenerateOutput; platform: GeneratePlatformId; canGenerateRow(row: RuleRow): boolean; classify(rule: Rule, selection: SelectionEntry, context: GeneratorContext): ClassificationResult; buildFiles(rules: GeneratableRule[], context: GeneratorContext): BundleFile[] }`
  - `GENERATORS: readonly Generator[]`, `generatorFor(output, platform): Generator | null`, `isOutputSupported(output): boolean` (any platform), `isOutputSupportedOn(output, platform): boolean`, `isPlatformSupported(platform, outputs: readonly GenerateOutput[]): boolean` (true when any chosen output has a generator on it; with no outputs chosen, false).
  - `bundleFiles.ts`: `complianceChunkFiles(chunks: Chunk[]): BundleFile[]` and `sharedReportFiles(manualEntries, sources, supportingChecksMarkdown): BundleFile[]`; `buildBundleFiles` keeps its signature and output, implemented as the two concatenated plus the duplicate-path guard.

- [ ] **Step 1: Write failing tests** in `registry.test.ts`:
  - `only macOS compliance has a generator`: `generatorFor('compliance','macos')` not null; `generatorFor('compliance','windows')`, `generatorFor('remediation','macos')`, `generatorFor('configuration','macos')` are null.
  - `derives support`: `isOutputSupported('compliance') === true`, `isOutputSupported('remediation') === false`; `isPlatformSupported('windows', ['compliance']) === false`; `isPlatformSupported('macos', ['compliance']) === true`; `isPlatformSupported('macos', []) === false`.
  - `macOS compliance accepts automated mscp rows with a bash or zsh check`: a row fixture `{ sourceName: 'mscp', assessment: { status: 'automated' }, checkTypes: ['bash'] }` → true; same with `checkTypes: ['powershell']` → false; `assessment.status: 'manual'` → false; `sourceName: 'cac_cis_rhel9'` with bash → false.
- [ ] **Step 2: Run** `bun run test src/logic/generate/registry.test.ts` - expect FAIL (module not found).
- [ ] **Step 3: Implement** the three files. `macosComplianceGenerator.classify` delegates to `classifyRule(rule, selection, context.coveredVersions, context.vocabularyIndex)`; `buildFiles` returns `complianceChunkFiles(packChunks(rules, context.vocabularyIndex))`. Its `canGenerateRow` languages come from the same set `checkPlan.ts` uses (export `GENERATED_LANGUAGES` from `checkPlan.ts` rather than duplicating it).
- [ ] **Step 4: Run** `bun run test` - expect all PASS (including existing bundle/chunking tests).
- [ ] **Step 5: Commit** `feat: add the Generate platform and generator registry` and push.

### Task 2: Supporter paths that can follow related links

**Files:**
- Modify: `webui/src/logic/indirectMappings.ts`
- Test: `webui/src/logic/indirectMappings.test.ts`

**Interfaces:**
- Produces: `interface SupporterPath extends SupportChainEntry { viaRelated: boolean }` and `supporterPaths(startRuleId: string, byRule: ReadonlyMap<string, MappedRule[]>, followRelated: boolean): SupporterPath[]`, plus `cachedSupporterPaths(...)` with the same signature, memoised per `byRule` like `cachedIndirectMappedRules`.

Algorithm: first take `supportChain(startRuleId, byRule, 'supported-by')`, all with `viaRelated: false`. When `followRelated`, then breadth-first from the start rule over hops whose step is `supported-by` or `related`, extending only where `canExtendPath(steps, hop.step)` allows, up to `INDIRECT_MAPPING_DEPTH_LIMIT`, adding each rule not already found by its shortest path (ties by `comparePaths`) with `viaRelated: true`. A rule reachable without a related hop therefore never gets a related path.

- [ ] **Step 1: Write failing tests** (graph fixtures built the way existing tests in this file build `byRule`):
  - `matches supportChain when related is off`: `supporterPaths('c', byRule, false)` deep-equals `supportChain('c', byRule, 'supported-by')` mapped with `viaRelated: false`.
  - `adds related-only supporters when on`: control `c` related to `x`, `x` supported by `r`; with `false`, `r` absent; with `true`, `r` present with `viaRelated: true` and path length 2.
  - `never uses two related hops`: `c` related `x`, `x` related `y`, `y` supported by `r` → `r` absent even with `true`.
  - `prefers a supports-only path`: `r` reachable by supports in 3 hops and via related in 2 → entry has `viaRelated: false`.
- [ ] **Step 2: Run** `bun run test src/logic/indirectMappings.test.ts` - expect FAIL.
- [ ] **Step 3: Implement** `supporterPaths` and `cachedSupporterPaths`.
- [ ] **Step 4: Run** the file's tests - expect PASS.
- [ ] **Step 5: Commit** `feat: find supporting rules through related links on request` and push.

### Task 3: Scope resolver

**Files:**
- Create: `webui/src/logic/generate/scope.ts`
- Test: `webui/src/logic/generate/scope.test.ts`

**Interfaces:**
- Consumes: Task 1 registry and platforms; Task 2 `cachedSupporterPaths`; `SupportedControlPath` from `logic/supportingChecks.ts`.
- Produces:
  - `const SELECTED_RULES_GROUP = 'selected-rules'`
  - `type RuleOverride = 'include' | 'exclude'`
  - `interface ScopeInput { outputs: readonly GenerateOutput[]; platform: GeneratePlatformId; mode: 'frameworks' | 'selected'; benchmarks: readonly string[]; selectedRuleIds: ReadonlySet<string>; followRelated: boolean; disabledLinkedGroups: readonly string[]; ruleOverrides: Readonly<Record<string, RuleOverride>>; rowsById: ReadonlyMap<string, RuleRow>; byRule: ReadonlyMap<string, MappedRule[]> }`
  - `interface ScopedRule { ruleId: string; placement: 'primary' | 'linked'; groupKey: string; viaRelated: boolean; supports: SupportedControlPath[]; outputs: GenerateOutput[]; included: boolean }`
  - `interface ScopeResult { primary: ScopedRule[]; linked: ScopedRule[]; linkedGroups: { groupKey: string; enabled: boolean; ruleCount: number; linkingControlIds: string[] }[]; manualAnchorIds: string[]; cannotGenerate: { ruleId: string; reason: string }[]; counts: { primary: number; linked: number; related: number; manual: number; total: number } }`
  - `resolveScope(input: ScopeInput): ScopeResult`
  - `frameworkRuleCount(input: Omit<ScopeInput, 'benchmarks' | 'mode'>, benchmark: string): number` (count of included rules for that one benchmark, used by step 2 cards)

Rules (from the spec's "Rule resolution"):
1. Seeds: frameworks mode, rows whose `benchmarks` include any chosen benchmark; selected mode, `selectedRuleIds`.
2. Seed on the platform, automated, and `canGenerateRow` true for at least one chosen output → primary, `groupKey` = the first chosen benchmark (in `benchmarks` order) the row carries, or `SELECTED_RULES_GROUP`. Seed on the platform and automated but no chosen output can generate it → `cannotGenerate` with reason `No generator for <output labels> on <platform label> yet`. Seeds on other platforms are ignored.
3. Manual seeds are anchors (into `manualAnchorIds`). For each anchor, `cachedSupporterPaths(anchor, byRule, followRelated)`; keep supporters on the platform, automated and generatable for a chosen output. Path length 1 → primary under the anchor's group key; longer → linked, `groupKey` = `rowsById.get(path[0].toRuleId).sourceName`. `viaRelated` from the path.
4. One `ScopedRule` per rule id; when reached several ways keep the strongest: primary over linked, then not-related over related, then shorter path, then group key order. `supports` collects every anchor it supports (shortest path each).
5. `included` = override if present, else `false` when its linked group is in `disabledLinkedGroups`, else `true`. Counts count included rules only; `related` counts included rules with `viaRelated` (they are also in primary/linked counts); `total` = primary + linked.
6. `outputs` = chosen outputs whose generator accepts the row.

- [ ] **Step 1: Write failing tests** with small `rowsById`/`byRule` fixtures (mscp rows, ISM manual rows tagged `e8_ml1`, an 800-53 manual row):
  - `seeds automated rules carrying a chosen benchmark as primary`
  - `pulls direct supporters of manual anchors into the anchor's group`
  - `groups deeper supporters under the linking framework` - mscp `r` supports 800-53 `n`, `n` supports ISM `i` tagged E8 ML1 → `r` linked with `groupKey: 'nist_800_53'`.
  - `places a rule reached directly and through a linked framework once, as primary`
  - `switching a linked group off excludes its rules but keeps them listed` - `included: false`, still in `linked`, counts drop.
  - `keeps rule overrides while a linked group is switched off` - override `include` on one rule of a disabled group → that rule `included: true`.
  - `follows related only when asked` - related-only supporter absent with `followRelated: false`, present with `viaRelated: true` and counted in `counts.related` with `true`.
  - `reports automated seeds no chosen output can generate` - a Windows seed with platform `windows` and outputs `['compliance']` → in `cannotGenerate`, not in primary.
  - `ignores rows from other platforms` - Windows 11 rows never appear when platform is `macos`.
  - `selected mode uses the selection as seeds` - same assertions for primary under `SELECTED_RULES_GROUP` and anchors from selected manual rules.
- [ ] **Step 2: Run** `bun run test src/logic/generate/scope.test.ts` - expect FAIL.
- [ ] **Step 3: Implement** `resolveScope` and `frameworkRuleCount`.
- [ ] **Step 4: Run** - expect PASS.
- [ ] **Step 5: Commit** `feat: resolve Generate scope from frameworks or the selection` and push.

### Task 4: Framework catalog and wizard state

**Files:**
- Create: `webui/src/logic/generate/frameworkCatalog.ts`
- Create: `webui/src/logic/generate/wizardState.ts`
- Create: `webui/src/state/generateWizardStore.ts`
- Test: `webui/src/logic/generate/frameworkCatalog.test.ts`, `webui/src/logic/generate/wizardState.test.ts`

**Interfaces:**
- Produces:
  - `type FrameworkGroup = 'ASD' | 'NIST' | 'Platform benchmarks'`; `interface FrameworkCard { benchmark: string; label: string; group: FrameworkGroup }`; `frameworkCards(rows: readonly RuleRow[], platform: GeneratePlatform, vocabularyIndex: VocabularyIndex): FrameworkCard[]`. Cards = benchmarks carried by rows of the platform's sources or of the control-framework sources (`asd_ism`, `asd_e4eit` → ASD; `nist_800_53`, `nist_800_171` → NIST). A benchmark carried by a control-framework source takes that group; otherwise `Platform benchmarks`. Sorted by group (ASD, NIST, Platform benchmarks) then label. Labels via `termLabel(index, 'benchmarks', code)`.
  - `type WizardStep = 'outputs' | 'cover' | 'values' | 'review'`
  - `interface WizardChoices { step: WizardStep; outputs: GenerateOutput[]; platform: GeneratePlatformId | null; mode: 'frameworks' | 'selected'; benchmarks: string[]; followRelated: boolean; disabledLinkedGroups: string[]; ruleOverrides: Record<string, RuleOverride>; valuesFilter: 'needed' | 'all' | null }`
  - `DEFAULT_WIZARD_CHOICES` (step `outputs`, outputs `[]`, platform `null`, mode `frameworks`, benchmarks `[]`, followRelated `false`, rest empty / null).
  - Pure reducers: `toggleOutput`, `choosePlatform`, `chooseMode`, `toggleBenchmark`, `setLinkedGroupEnabled`, `setRuleOverride(choices, ruleId, override | null)`, `startFromSelection(choices)` (mode `selected`, step `cover` if any output chosen else `outputs`), and `normalizeChoices(choices, context: { offeredBenchmarks: ReadonlySet<string>; scopeRuleIds: ReadonlySet<string>; linkedGroupKeys: ReadonlySet<string>; selectedCount: number }): WizardChoices` which drops unsupported outputs (`isOutputSupported`), a platform no longer supported for the outputs, benchmarks not offered, overrides for rules not in scope, disabled groups no longer present, and turns mode `selected` with `selectedCount === 0` into `frameworks`.
  - `useGenerateWizardStore` (zustand `persist`, name `intune-toolkit:generate-wizard`, version 1) holding `WizardChoices` plus one action per reducer and `setStep`, `setFollowRelated`, `setValuesFilter`, `normalize(context)`.

- [ ] **Step 1: Write failing tests**:
  - catalog: `groups E8 under ASD and 800-53 Moderate under NIST even when mscp rows carry it`; `offers CIS Level 1 under Platform benchmarks for macOS`; `never offers Windows Server or Linux benchmarks` (rows of `lockdown_cis_windows2022` / `cac_cis_rhel9` with unique benchmark codes → absent for both platforms).
  - wizard state: `prunes benchmarks and overrides after a platform change`; `falls back to frameworks mode when the selection is empty`; `drops outputs that have no generator` (persisted `['remediation','compliance']` → `['compliance']`); `startFromSelection lands on cover with outputs kept`; `setRuleOverride(null) removes the override`.
- [ ] **Step 2: Run** both test files - expect FAIL.
- [ ] **Step 3: Implement** catalog, reducers and the store (store actions call the reducers, as `selectionStore` does with `selectionEntry.ts`).
- [ ] **Step 4: Run** `bun run test` - expect PASS.
- [ ] **Step 5: Commit** `feat: add the Generate framework catalog and wizard state` and push.

### Task 5: Generate view, progress bar and step 1

**Files:**
- Create: `webui/src/views/GenerateView.tsx`
- Create: `webui/src/components/generateWizard/WizardProgress.tsx`, `OutputsStep.tsx`, `WizardFooter.tsx`
- Modify: `webui/src/views/viewRegistry.tsx` (add `{ id: 'generate', label: 'Generate', render: (context) => <GenerateView {...context} /> }` after Frameworks), `scripts/route-pages.mjs` (`VIEW_IDS` gains `'generate'`), `webui/src/views/viewRegistry.test.tsx` if it pins the list
- Modify: `webui/src/components/layout/AppShell.tsx` - toolbar `onGenerate` calls `useGenerateWizardStore.getState().startFromSelection()` then `setView('generate')`; keep `isReviewingSelection` until Task 9.
- Test: `webui/e2e/generate-wizard.spec.ts` (new)

**Interfaces:**
- Consumes: Task 1 registry, Task 4 store.
- Produces: `GenerateView` renders the step named by `step` from the store; `WizardProgress({ steps: { id: WizardStep; label: string; badge?: string }[]; current: WizardStep })`; `WizardFooter({ left?: ReactNode; hint?: ReactNode; primary: { label: string; disabled: boolean; onClick: () => void } })`. The values step appears in `steps` only when GenerateView's `hasValueStep` is true (wired in Task 7; `false` until then).

Step 1 copy and behaviour exactly as the spec's "Step 1" table and the mockup: three cards with check box, icon, title, description, "Imports into" line, platform pills (green when `isOutputSupportedOn`, grey "Unsupported" otherwise); a card with no supported platform is greyed, shows "Unsupported", has `aria-disabled="true"` and ignores clicks. Footer hint "N selected · <titles>" and **Continue** (disabled with none selected). Cards use buttons with `aria-pressed`.

- [ ] **Step 1: Write the failing e2e test** `step 1 offers compliance and greys out the rest`: visit `/generate`; the Compliance policies card is enabled; Configuration profiles and Remediation scripts cards have `aria-disabled="true"` and show "Unsupported"; Continue disabled until Compliance is pressed.
- [ ] **Step 2: Run** `PLAYWRIGHT_BASE_URL=http://localhost:5199 bun run test:e2e e2e/generate-wizard.spec.ts` - expect FAIL.
- [ ] **Step 3: Implement** the view, registration, route page id, progress, footer and step 1.
- [ ] **Step 4: Run** the spec and `bun run test` (view registry test) - expect PASS; screenshots of step 1 at 375px and 1280px, read them.
- [ ] **Step 5: Commit** `feat: add the Generate view with its first step` and push.

### Task 6: Step 2 - What to cover

**Files:**
- Create: `webui/src/components/generateWizard/CoverStep.tsx`, `FrameworkCardGrid.tsx`, `ScopeSummaryPanel.tsx`
- Modify: `webui/src/views/GenerateView.tsx` (compute `resolveScope` with `useMemo` from store + `rowsById` + `byRule` from `useRuleMappings()`, call `normalize` when its context changes)
- Test: `webui/e2e/generate-wizard.spec.ts`

**Interfaces:**
- Consumes: Task 3 `resolveScope`, `frameworkRuleCount`; Task 4 `frameworkCards`, store.

Behaviour per the spec's "Step 2": segmented switch (My selected rules shows the count of enabled known selections and is disabled with hint "Select rules in the Frameworks tab first" when 0); platform cards from `GENERATE_PLATFORMS` with Unsupported state from `isPlatformSupported`; framework grid (Frameworks mode) with search, groups, per-card count "about N rules" from `frameworkRuleCount`, cards with 0 greyed with "No <platform label> rules mapped yet" and not selectable; Mapping radio (Supported rules only / Also follow related rules, with the descriptions from the spec); summary panel "about N automatable rules will be loaded", lines for directly / linked frameworks / related (only when on) / manual controls (not generated), and chips. Footer Back and **Review N rules** (label "Continue" when the values step will show); disabled when `counts.total` is 0.

- [ ] **Step 1: Write failing e2e tests**:
  - `E8 ML1 on macOS loads rules`: choose Compliance, Continue, macOS, Essential Eight ML1 → summary total > 0 and primary line > 0; Windows platform card `aria-disabled="true"` with "Unsupported".
  - `related adds rules`: note total, choose Also follow related rules → related line appears and total is >= the previous total.
  - `selected mode is disabled with nothing selected`.
- [ ] **Step 2: Run** the spec - expect FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** the spec - expect PASS; screenshots at 375px and 1280px (summary panel stacks below the grid on narrow), read them.
- [ ] **Step 5: Commit** `feat: choose platform and frameworks in the Generate wizard` and push.

### Task 7: Step 3 - Set values

**Files:**
- Create: `webui/src/logic/generate/valueStep.ts`, `webui/src/components/generateWizard/ValuesStep.tsx`, `ValueRuleCard.tsx`
- Modify: `webui/src/views/GenerateView.tsx` (`hasValueStep` = any included scoped rule whose row `hasOdv`)
- Test: `webui/src/logic/generate/valueStep.test.ts`, `webui/e2e/generate-wizard.spec.ts`

**Interfaces:**
- Consumes: `effectiveOdvValue`, `usableOdvValues`, `prepareOdvValue`, `odvSubstitutionMode`, `odvQuickPicks` from `logic/odv.ts`; `OrgDefinedValueInput` from `components/rules/OrgDefinedValueInput.tsx`; `useFetchedRules` for included rules with `hasOdv`.
- Produces:
  - `type OdvStatus = 'needed' | 'default' | 'set'`
  - `interface ValueRuleEntry { ruleId: string; status: OdvStatus; odvStatuses: { name: string; status: OdvStatus }[] }` (rule status = `needed` if any ODV needed, else `set` if any set, else `default`)
  - `valueRuleEntries(rules: readonly Rule[], selections: SelectionMap): ValueRuleEntry[]` - `set` when a stored value is usable, `default` when no usable stored value but `effectiveOdvValue(odv, null)` is not null, `needed` otherwise (including an unusable stored value).
  - `defaultValuesFilter(entries): 'needed' | 'all'`
  - `benchmarkFill(rules: readonly Rule[], benchmark: string): { ref: RuleRef; name: string; value: OrgDefinedValue }[]` - one entry per ODV with `by_benchmark[benchmark]` that passes `prepareOdvValue`, value canonicalised.

UI per the spec's "Step 3": two radio cards with counts (filter stored as `valuesFilter`, initialised from `defaultValuesFilter` when null); search; one "Fill all with: <label> values" button per chosen benchmark that has at least one fill entry; one `ValueRuleCard` per rule (title with ODVs displayed, rule id, "supports …" / "linked via …" line from the `ScopedRule`, status badge, one `OrgDefinedValueInput` per ODV with `onCommit` → `setOdvValue`, `onClear` → `clearOdvValue`; the input's own quick picks show benchmark suggestions, and the one matching a chosen benchmark gets the selected style); "Leave this rule out of the download" when the ODV has no quick picks (sets override `exclude`); satisfied rules collapsed in "All" with value chip and Change. Side panel meter and counts. Footer Back, "N still need a value", **Continue to review** (never disabled).

- [ ] **Step 1: Write failing unit tests**: `marks a rule with no default and no stored value as needed`; `treats an invalid stored value as needed`; `marks a usable stored value as set`; `opens on needed when any exist, else all`; `benchmarkFill skips values that fail validation`.
- [ ] **Step 2: Write failing e2e test** `values step appears only when needed`: a framework run whose rules include an mscp rule with an ODV shows "Set values" in the progress bar; filling a needed value moves the "still need a value" count down; a run of rules without ODVs has no values step.
- [ ] **Step 3: Run** both - expect FAIL.
- [ ] **Step 4: Implement**.
- [ ] **Step 5: Run** both - expect PASS; screenshots at 375px and 1280px, read them.
- [ ] **Step 6: Commit** `feat: set organisation values in the Generate wizard` and push.

### Task 8: Download plan

**Files:**
- Create: `webui/src/logic/generate/downloadPlan.ts`
- Test: `webui/src/logic/generate/downloadPlan.test.ts`

**Interfaces:**
- Consumes: Task 1 `generatorFor`, `GeneratorContext`, `complianceChunkFiles`, `sharedReportFiles`; `buildSupportingChecksMarkdown`, `automatedSupportByControl` from `logic/supportingChecksReport.ts`.
- Produces:
  - `interface DownloadPlanInput { scope: ScopeResult; outputs: readonly GenerateOutput[]; platform: GeneratePlatformId; rulesById: ReadonlyMap<string, Rule>; anchorRulesById: ReadonlyMap<string, Rule>; selections: SelectionMap; context: GeneratorContext }`
  - `interface DownloadPlan { byOutput: { output: GenerateOutput; generatable: GeneratableRule[]; cannotGenerate: { id: string; title: string; reason: string }[] }[]; needsValue: { id: string; title: string; reason: string }[]; manual: ManualAttestationEntry[]; supportingChecksMarkdown: string | null; ruleCount: number }`
  - `planDownload(input: DownloadPlanInput): DownloadPlan` - for each included scoped rule and each of its `outputs`, `generator.classify(rule, selections[id] ?? createSelectionEntry(ref), context)`: generatable → that output; `manual` → that output's `cannotGenerate` (full-rule check rejected it); `blocked` → `needsValue` once per rule (excluded from every output). Manual anchors classify to `manual` entries with `automatedSupportRuleIds` from the generatable rules that support them. `supportingChecksMarkdown` lists the generatable non-seed rules as included and excluded scoped rules as excluded (null when none included).
  - `downloadFiles(plan: DownloadPlan, context: GeneratorContext): BundleFile[]` - each output's `generator.buildFiles(generatable)` followed by `sharedReportFiles(plan.manual, context.sources, plan.supportingChecksMarkdown)`.

- [ ] **Step 1: Write failing tests**: `leaves rules needing a value out without blocking` (rule with ODV and no default → in `needsValue`, absent from `generatable`, plan still has files); `moves rules the full check rejects to cannot generate`; `builds a checklist-only download` (only manual anchors → `downloadFiles` returns just `manual-attestation.md`); `produces the same compliance files as today for a hand-picked selection` (compare against `buildBundleFiles` on the same rules).
- [ ] **Step 2: Run** - expect FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** `bun run test` - expect PASS.
- [ ] **Step 5: Commit** `feat: plan Generate downloads across outputs` and push.

### Task 9: Step 4 - Review & download, and retire the old screen

**Files:**
- Create: `webui/src/components/generateWizard/ReviewStep.tsx`, `ScopeGroupPanel.tsx`, `LinkedFrameworkPanel.tsx`, `ReviewSidePanel.tsx`, `ChecksStatusLine.tsx`
- Modify: `webui/src/views/GenerateView.tsx`
- Modify: `webui/src/components/layout/AppShell.tsx`, `webui/src/views/viewContext.ts`, `webui/src/views/FrameworksView.tsx` (remove `isReviewingSelection`, `onCloseReview`, `enabledSelections` if now unused)
- Delete: `webui/src/components/generate/GenerateReviewScreen.tsx`, `SupportingChecksPanel.tsx`, `SupportingCheckRow.tsx`, `SupportingCheckDetailsDialog.tsx`, `BundleGroupCard.tsx`, `webui/src/logic/generateReview.ts` and its test - only those with no remaining importers after the change (check with Grep before deleting). Keep `GenerateChecksPanel.tsx` (used inside `ChecksStatusLine`) and `ManualAttestationReport.tsx` if reused.
- Replace: `webui/e2e/generate-checks.spec.ts` and `webui/e2e/supporting-checks.spec.ts` assertions with the same intents against the new flow (move them into `generate-wizard.spec.ts` or keep the files, but no test may reference the removed screen).
- Test: `webui/e2e/generate-wizard.spec.ts`

**Interfaces:**
- Consumes: Task 3 scope, Task 8 `planDownload` / `downloadFiles`, `buildZip`, `useFetchedRules`, `buildGenerateChecks` / `hasBlockingCheck` and the release-check loading moved from `GenerateReviewScreen` (`loadReleaseChecks` becomes a function in `logic/generate/releaseChecks.ts` or stays a module-level function of `ReviewStep.tsx`; its behaviour is unchanged).

Behaviour per the spec's "Step 4": summary strip with Change (goes to `cover`); Your frameworks panels (one per primary group, label via `termLabel` or "Your selected rules"); rows with checkbox (→ `setRuleOverride`), explanation line, per-output markers (C / P / R, only chosen outputs), value chip + "Change" (→ step `values`) for rules with ODVs, "Needs a value" flag for `needsValue` rules; "Show all N" collapse after 10 rows. Linked framework panels with switch (→ `setLinkedGroupEnabled`), "+N rules", linking controls, expandable rule list, unticked rows struck through "removed by you", related-only rules in a "Related" sub-group with a Related tag. Not generated: manual controls (checklist) and `cannotGenerate` + full-check rejections with reasons. Side panel: total, stacked bar (your frameworks / linked / removed), per-output counts with file description, `ChecksStatusLine` ("No problems found" or expandable `GenerateChecksPanel`), **Download (.zip)** (disabled only while loading or `hasBlockingCheck`, and when the plan would produce no files), notes for rules with no automatic fix. Zip name unchanged (`intune-toolkit-bundle-YYYY-MM-DD.zip`).

- [ ] **Step 1: Write failing e2e tests**:
  - `E8 ML1 macOS run downloads a zip`: complete the wizard, Download → a download event with the expected filename; zip contains `manual-attestation.md` and at least one `-discovery.sh`.
  - `switching a linked framework off lowers the total`.
  - `unticking a rule strikes it through and lowers the total`.
  - `toolbar Generate opens the wizard in selected mode`: select two rules on the all-rules page, press Generate → URL `/generate`, step 2 with My selected rules active.
  - The intents of the old `generate-checks` / `supporting-checks` specs (blocked and release checks show in the checks line; supporting rules of a selected manual control are listed and can be removed).
- [ ] **Step 2: Run** the spec - expect FAIL.
- [ ] **Step 3: Implement** the review step, then remove the old sub-screen and its now-unused code.
- [ ] **Step 4: Run** `bun run test`, `bun run lint`, `npx tsc -b` (from `webui/`), and the full e2e suite (higher-risk change: it removes a screen) - expect all PASS. Screenshots of steps 2 to 4 at 375px and 1280px, read them; the download button must stay reachable on narrow screens.
- [ ] **Step 5: Commit** `feat: review and download in the Generate wizard, replacing the old screen` and push.
- [ ] **Step 6:** Add the progress log entry below for the finished project, commit `docs: log the Generate wizard in its plan`, push.

## Progress log

- 2026-12-08: Design approved and committed (`87718679c docs: design the Generate wizard`); this plan written.
- 2026-12-08: Tasks 1 to 9 implemented subagent-driven, each with a task review. Logic: `4a794ca3b feat: add the Generate platform and generator registry`, `7af30be93 feat: find supporting rules through related links on request`, `96e97511a feat: resolve Generate scope from frameworks or the selection` + `fa06a716c fix: anchor only untargeted or on-platform manual rules in Generate scope`, `7841e4305 feat: add the Generate framework catalog and wizard state`, `d11380701 feat: plan Generate downloads across outputs`. UI: `5f2820492 feat: add the Generate view with its first step` + `e9bddf487 fix: tint the chosen output card and compact the progress bar on narrow screens`, `0a65752e5 feat: choose platform and frameworks in the Generate wizard` (also fixed untargeted rows carrying `none` as a target key, so ISM/NIST controls now anchor), `f2500b5e2 feat: set organisation values in the Generate wizard`, `00497f22a feat: review and download in the Generate wizard, replacing the old screen` + `d7b9475cb fix: warn about rules needing a value and restore the Intune deploy guidance`. Changes made during implementation: rules needing a value show as a non-blocking warning in the review checks line; manual-only runs reach review via "Review manual controls"; the "How to deploy in Intune" guidance is kept as a collapsible in the side panel; "Fill all with" skips user-set and left-out rules. Data note: every `supports` mapping today is one hop (mSCP to ISM / 800-53 / 800-171) and `related` links exist only E4EIT-ISM and 800-171-800-53, so linked-framework panels appear only with "Also follow related rules" on.
- 2026-12-08: Final whole-branch review: ready with fixes. Open before merge: values step and download disagree on an invalid stored value; "Leave this rule out" hides the card; unticking the only output prunes linked-framework switches; a chosen framework card that drops to 0 cannot be unticked; `supporting-checks.md` words related hops as "supports". Fix wave interrupted by an API spend limit; to resume.
- 2026-12-08: Final-review fixes landed and passed a scoped re-review: the values step and the generator share one value check (`resolveOdvValue`), left-out rules stay listed with undo, empty outputs no longer prune linked-framework choices, a chosen 0-count framework card can be unticked, `supporting-checks.md` words related hops correctly and no longer lists seed rules, and the review explains when there is nothing to download. Commit: `a63e6700f fix: align the Generate wizard's values step, scope choices and supporting-checks report`. Follow-up: the value input shows "null" for a value with no default (no such value in today's library).
