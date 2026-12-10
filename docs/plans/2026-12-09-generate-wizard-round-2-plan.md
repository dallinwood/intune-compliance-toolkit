# Generate Wizard Round 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Generate wizard readable and clear: a Settings panel instead of header buttons, real frameworks then their benchmarks on step 2, automated-only counts with manual controls shown only as "automatable", notes on review rule rows, and clickable progress steps.

**Architecture:** Pure logic changes in `webui/src/logic/generate/` (scope semantics, catalog, wizard state, breakdown, notes, step availability) and `webui/src/state/` (theme preference, page size), each with Vitest; UI changes in `webui/src/components/generateWizard/`, `components/layout/` and `components/selection/`, each verified with Playwright and screenshots.

**Tech Stack:** React 19 + TypeScript, Tailwind + shadcn on @base-ui/react, zustand `persist`, Vitest (node), Playwright. Bun scripts; `bun run test:e2e` runs on Node.

**Spec:** `docs/superpowers/specs/2026-12-09-generate-wizard-round-2-design.md` (mockup `docs/superpowers/specs/2026-12-08-generate-wizard-mockups/round-2.html`). Builds on `docs/superpowers/specs/2026-12-08-generate-wizard-design.md`.

## Global Constraints

- Keep the existing visual language: chosen = `border-primary bg-primary/10 ring-2 ring-primary`, theme tokens only, shadcn components, lucide-react icons. "Readable and clear" is the acceptance bar for every screen.
- Step 2 never shows or counts manual controls. A manual control appears only as "automatable" when at least one included, generatable automated rule supports it; otherwise it is not listed anywhere in the wizard and not in the download.
- `manual-attestation.md` lists only automatable controls with their covering rules and is omitted from the zip when there are none. Zip name and compliance bundle layout are otherwise unchanged.
- Frameworks and benchmarks that would bring 0 generatable rules (under the current mapping setting) are hidden; a chosen one that drops to 0 stays visible in its 0 state so it can be unticked.
- A chosen framework with no chosen benchmark covers all of it; chosen benchmarks narrow their framework. Only chosen frameworks' own rules seed the run.
- Platforms remain macOS (`mscp`) and Windows 11 (`lockdown_cis_windows11`); everything unsupported derives from the generator registry.
- New copy uses "organisation"; no em dashes anywhere; full descriptive names; comments only for a non-obvious why.
- Commits: `type: summary`, no `Co-Authored-By` or AI attribution; push after each (branch is not `main`).
- Coordinator owns the dev server on 5199; subagents use `PLAYWRIGHT_BASE_URL=http://localhost:5199` and never start/stop one. Every rendering change: run its e2e spec and read screenshots at ~375px and ~1280px.

## Review Focus

1. **Deselecting a framework that has chosen benchmarks** - its benchmarks are dropped too, and the benchmark section never shows a group for an unchosen framework. Test: Task 4 `dropping a framework drops its benchmarks`.
2. **Round-1 persisted state** (benchmarks but no frameworks) - choices load without losing the run: each benchmark's framework becomes chosen. Test: Task 4 `migrates round-1 benchmarks to their frameworks`.
3. **A rule seeded by two chosen frameworks/benchmarks** - counted once in the total, listed under both in "By framework", and the overlap row makes the rows add up. Test: Task 3 `breakdown rows add up to the total with overlap`.
4. **Jumping to a later step whose prerequisites changed** (e.g. outputs unticked on step 1) - later steps lock again and the user cannot land on an empty review. Test: Task 8 `locks later steps when an earlier step is incomplete`.
5. **Page size from an old shared link** (`?size=200`) - ignored without error; the Settings value applies and `size` is removed from the URL. Test: Task 1 `ignores a size parameter in the URL`.

---

### Task 1: Settings logic - theme preference and page size

**Files:**
- Modify: `webui/src/state/theme.ts`, `webui/src/hooks/useTheme.ts`, `webui/src/state/urlState.ts`, `webui/src/state/filterStore.ts`
- Test: `webui/src/state/theme.test.ts`, `webui/src/state/urlState.test.ts`, `webui/src/state/filterStore.test.ts` (existing files; add cases)

**Interfaces:**
- Produces:
  - `type ThemePreference = Theme | 'system'`; `ThemeController` gains `getPreference(): ThemePreference` and `setPreference(preference: ThemePreference): void` (`'system'` removes the stored theme so the colour-scheme query decides). `useTheme()` returns `{ theme, preference, setPreference }` (keep `setTheme` only if other callers need it; grep).
  - `size` no longer read from or written to the URL: drop it from URL parse/serialize and from `RULES_PARAMETER_NAMES`; the filter store's size comes only from localStorage (`intune-toolkit:page-size`, existing key) with `DEFAULT_PAGE_SIZE` fallback; `setSize` still stores it.

- [ ] **Step 1: Write failing tests**: `theme: system preference clears the stored theme and follows the query`; `theme: getPreference reports system when nothing is stored`; `urlState: ignores a size parameter in the URL` (parse `?size=200` → size is the default, serialize never emits `size`); `filterStore: size comes from storage even when the URL names one`.
- [ ] **Step 2: Run** `bun run test src/state` - expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun run test` - expect PASS (update existing tests that asserted `size` in URLs).
- [ ] **Step 5: Commit** `feat: remember theme preference and page size outside the URL` and push.

### Task 2: Settings panel and header

**Files:**
- Create: `webui/src/components/ui/popover.tsx` (shadcn-style wrapper over `@base-ui/react` Popover, same conventions as `ui/tooltip.tsx`), `webui/src/components/layout/SettingsPanel.tsx`
- Modify: `webui/src/components/layout/AppShell.tsx` (gear button next to Search; remove `onGenerate` wiring), `webui/src/components/selection/SelectionToolbar.tsx` (remove Generate button and ExportImportControls; keep "N selected · Clear selection"), `webui/src/components/layout/AttributionFooter.tsx` (remove ThemeToggle; delete `ThemeToggle.tsx` if unused), `webui/src/components/rules/PagingBar.tsx` (remove the size selector; keep page navigation)
- Test: `webui/e2e/settings.spec.ts` (new); update specs that clicked header Export/Import, the header Generate button, the footer theme toggle or the paging size select

**Interfaces:**
- Consumes: Task 1 `useTheme().preference/setPreference`, filter store `size/setSize`, existing `ExportImportControls`.
- Produces: `SettingsPanel()` - a Popover opened by a "Settings" button (gear icon, accessible name "Settings") with three sections in this order and copy from the spec: **Rule lists** (segmented 25 / 50 / 100 / 200 / Infinite scroll, help "How long rule lists are shown, everywhere in the toolkit."), **Appearance** (Light / Dark / Match system), **Your settings file** (help "Selected rules, organisation values and supporting-check choices. Use it to back up or share your setup." plus Export and Import buttons). Sections are rendered from an array so more can be added.

- [ ] **Step 1: Write failing e2e tests**: `header has no Generate button` (Frameworks view; no button named "Generate" in the header; the Generate tab remains); `settings exports and imports` (open Settings → Export downloads the settings file; Import accepts it); `rows per page persists` (choose 25 in Settings, reload, rules table shows 25 per page and URL has no `size`); `appearance match system` (choose Dark → `html.dark`; choose Match system → follows emulated colour scheme).
- [ ] **Step 2: Run** the spec - expect FAIL.
- [ ] **Step 3: Implement**, then fix every existing spec that relied on the removed controls (grep e2e for `Export`, `Import`, `Dark mode`, `Generate`, the size select).
- [ ] **Step 4: Run** `bun run test`, tsc, lint and the touched e2e specs - expect PASS; screenshots of the open Settings panel at 375px and 1280px, read them.
- [ ] **Step 5: Commit** `feat: move export, import and display options into a Settings panel` and push.

### Task 3: Scope - frameworks narrowed by benchmarks, automatable controls, breakdown

**Files:**
- Modify: `webui/src/logic/generate/scope.ts`
- Test: `webui/src/logic/generate/scope.test.ts`

**Interfaces:**
- Produces (changes to existing types):
  - `ScopeInput` gains `frameworks: readonly string[]` (source names). Seeds in frameworks mode = rows whose `sourceName` is a chosen framework AND (no chosen benchmark belongs to that framework OR the row carries one of the chosen benchmarks belonging to it). A benchmark belongs to a framework when any row of that source carries it (compute from `rowsById`).
  - Primary `groupKey` = `"<sourceName>"` for a whole-framework seed, `"<sourceName>|<benchmark>"` for a narrowed seed (first matching chosen benchmark); supporters at path length 1 take their anchor's group key. Export `groupKeyParts(groupKey): { framework: string; benchmark: string | null }`.
  - `ScopedRule` gains `groupKeys: string[]` (every primary group the rule qualifies for, strongest first; `groupKey === groupKeys[0]` for primary rules).
  - `ScopeCounts`: remove `manual`; add `automatableControls: number`. `ScopeResult`: rename `manualAnchorIds` to `anchorIds` (all anchors, used for mapping and download) and add `automatableControlIds: string[]` (anchors supported by at least one included rule with at least one output).
  - `frameworkRuleCount(input: Omit<ScopeInput, 'frameworks' | 'benchmarks' | 'mode'>, framework: string): number` and `benchmarkRuleCount(input: same, framework: string, benchmark: string): number` (included rules for that one choice).
  - `coverageBreakdown(scope: ScopeResult): { byGroup: { groupKey: string; count: number }[]; overlap: number; direct: number; linked: number; related: number; automatableControls: number }` - `byGroup` counts included primary rules in every group of `groupKeys`; `overlap = sum(byGroup) - counts.primary` (shown as a negative row); `direct = counts.primary`, `linked = counts.linked`, `related = counts.related`.

- [ ] **Step 1: Write failing tests**: `a framework with no chosen benchmark seeds all its rules`; `chosen benchmarks narrow only their own framework`; `does not seed rules of unchosen frameworks that carry a chosen benchmark` (mscp row tagged 800-53 Moderate, only NIST 800-53 chosen → not a seed, arrives as a supporter if mapped); `counts automatable controls only when a supporter is included`; `breakdown rows add up to the total with overlap`; existing tests updated for `frameworks`, `anchorIds`, no `manual` count.
- [ ] **Step 2: Run** `bun run test src/logic/generate/scope.test.ts` - expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun run test` - expect PASS (fix compile errors in callers minimally; UI rework happens in Tasks 5 and 6).
- [ ] **Step 5: Commit** `feat: scope Generate by frameworks narrowed by benchmarks` and push.

### Task 4: Framework options and wizard state

**Files:**
- Modify: `webui/src/logic/generate/frameworkCatalog.ts`, `webui/src/logic/generate/wizardState.ts`, `webui/src/state/generateWizardStore.ts`
- Test: `webui/src/logic/generate/frameworkCatalog.test.ts`, `webui/src/logic/generate/wizardState.test.ts`

**Interfaces:**
- Produces:
  - `interface FrameworkOption { sourceName: string; label: string; kind: 'platform' | 'control'; benchmarks: { code: string; label: string }[] }` and `frameworkOptions(rows, sources: ManifestSource[], platform: GeneratePlatform, vocabularyIndex): FrameworkOption[]` - the platform's sources (`kind: 'platform'`) then the control-framework sources `asd_ism`, `asd_e4eit`, `nist_800_53`, `nist_800_171` (`kind: 'control'`), labels from `display_name`, benchmarks = codes carried by that source's rows, labelled via `termLabel`, sorted by label. Replaces `frameworkCards` (remove it and `FrameworkGroup` once unused).
  - `WizardChoices` gains `frameworks: string[]`; persist version 2. Reducers: `toggleFramework(choices, sourceName)` (removing a framework also removes its benchmarks - needs the framework's benchmark codes: signature `toggleFramework(choices, sourceName, frameworkBenchmarks: readonly string[])`); `toggleBenchmark` unchanged.
  - `NormalizeContext` gains `offeredFrameworks: ReadonlySet<string>` and `frameworksByBenchmark: ReadonlyMap<string, readonly string[]>`; `normalizeChoices` (a) when `frameworks` is empty and `benchmarks` is not (round-1 state), sets `frameworks` to every framework carrying those benchmarks, (b) drops frameworks not offered and benchmarks whose frameworks are not chosen. Stays idempotent and reference-stable.

- [ ] **Step 1: Write failing tests**: `offers mSCP then the control frameworks for macOS`; `lists each framework's own benchmarks`; `never offers Windows Server or Linux sources`; `dropping a framework drops its benchmarks`; `migrates round-1 benchmarks to their frameworks`; `drops benchmarks whose framework is not chosen`; normalize idempotence test extended.
- [ ] **Step 2: Run** both files - expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun run test` - expect PASS.
- [ ] **Step 5: Commit** `feat: choose real frameworks in Generate wizard state` and push.

### Task 5: Step 2 UI - frameworks, benchmarks, mapping box, right panel

**Files:**
- Modify: `webui/src/components/generateWizard/CoverStep.tsx`, `FrameworkCardGrid.tsx` (frameworks grid), `ScopeSummaryPanel.tsx`, `webui/src/views/GenerateView.tsx`
- Create: `webui/src/components/generateWizard/BenchmarkChips.tsx`, `MappingSwitch.tsx`
- Test: `webui/e2e/generate-wizard.spec.ts`

**Interfaces:**
- Consumes: Task 3 `frameworkRuleCount`, `benchmarkRuleCount`, `coverageBreakdown`, `groupKeyParts`; Task 4 `frameworkOptions`, `toggleFramework`, normalize context.

Behaviour per spec goals 3 to 5 and the mockup: top row = title, help, Frameworks / My selected rules switch, and on the right a compact **Mapping** box (two-way switch "Supported only" / "+ Related", one help line); Platform cards; **Frameworks** grid (cards show `label`, "about N <platform> rules" or "about N <platform> rules through mappings" for control frameworks, tag "Platform baseline" / "N benchmarks" / "No benchmarks"; frameworks with count 0 hidden unless chosen); **Benchmarks** section (only when a framework is chosen; one group per chosen framework with benchmarks; chips with "~N"; 0-count chips hidden unless chosen; heading "Benchmarks · optional" and the spec's help line). Right panel: "Will be loaded", big total, "automated <platform> rules", **By framework** rows (`label` or `label · benchmark label`) plus "In both" negative row when overlap > 0, **How they were found** (Map straight to a chosen control / Through a linked framework / Of which related, only when Related on), a "Covers N controls through automated rules" line when > 0, and the unticking note. No manual figures anywhere. Footer "Review N rules" disabled when total is 0; remove the round-1 "Review manual controls" label.

- [ ] **Step 1: Write failing e2e tests**: `frameworks then benchmarks` (macOS → frameworks list shows "NIST macOS Security Compliance Project", "NIST SP 800-53 Rev. 5", "ASD Information Security Manual"; no Benchmarks section until one is chosen; choosing ISM shows Essential Eight chips under its heading); `hides frameworks that generate nothing` (E4EIT absent with Supported only, present with + Related); `no manual counts on step 2` (page text has no "Manual"); `breakdown adds up` (NIST 800-53 Moderate + ISM E8 ML1 → By framework rows minus overlap equals the total).
- [ ] **Step 2: Run** - expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the spec - expect PASS; screenshots at 375px and 1280px, read them (mapping box must not crowd the title at 375px; stack it below).
- [ ] **Step 5: Commit** `feat: pick frameworks then benchmarks on the Generate cover step` and push.

### Task 6: Automatable controls in review and download

**Files:**
- Modify: `webui/src/logic/generate/downloadPlan.ts`, `webui/src/logic/bundleFiles.ts` (`sharedReportFiles` omits `manual-attestation.md` when there are no entries), `webui/src/components/generateWizard/ReviewStep.tsx` (replace the manual-controls panel with an **Automatable controls** panel listing each control with the automated rules that cover it), `webui/src/logic/manualAttestationReport.ts` if its heading/intro copy must say "automatable controls"
- Test: `webui/src/logic/generate/downloadPlan.test.ts`, `webui/src/logic/bundleFiles.test.ts` (or existing), e2e `generate-wizard.spec.ts`, and update `smoke.spec.ts`, `asd-e4eit.spec.ts`, `supporting-checks.spec.ts` checklist-only expectations

**Interfaces:**
- Consumes: Task 3 `anchorIds`, `automatableControlIds`.
- Produces: `DownloadPlan.manual` contains only automatable controls (anchors with at least one generatable covering rule), each with `automatedSupportRuleIds` non-empty; `downloadFiles` omits `manual-attestation.md` when `plan.manual` is empty; `hasNothingToDownload` is true when no output generates anything (a manual-only run).

- [ ] **Step 1: Write failing tests**: `lists only anchors covered by a generatable rule`; `omits the checklist file when no control is automatable`; e2e `review shows automatable controls with their rules` and `no manual-controls panel`.
- [ ] **Step 2: Run** - expect FAIL.
- [ ] **Step 3: Implement**, then update the specs that downloaded checklist-only zips to the new behaviour.
- [ ] **Step 4: Run** `bun run test` and the touched e2e specs - expect PASS; screenshots of the review step at 375px and 1280px, read them.
- [ ] **Step 5: Commit** `feat: show manual controls only as automatable in Generate` and push.

### Task 7: Notes on review rule rows

**Files:**
- Create: `webui/src/logic/generate/ruleNotes.ts`, `webui/src/components/generateWizard/RuleNoteIcon.tsx`
- Modify: `webui/src/components/generateWizard/ScopeGroupPanel.tsx`, `LinkedFrameworkPanel.tsx`, `ChecksStatusLine.tsx`, `ReviewSidePanel.tsx`, `ReviewStep.tsx`
- Test: `webui/src/logic/generate/ruleNotes.test.ts`, `webui/e2e/generate-wizard.spec.ts`, `webui/e2e/generate-checks.spec.ts`

**Interfaces:**
- Consumes: `GenerateCheck` / `CheckOccurrence` from `logic/generateChecks.ts`; Task 2 `ui/popover.tsx`.
- Produces:
  - `interface RuleNote { severity: 'warning' | 'info'; message: string; detail: string | null; checkId: GenerateCheckId }`; `ruleNotes(checks: readonly GenerateCheck[]): { byRule: Map<string, RuleNote[]>; general: GenerateCheck[] }` - occurrences become per-rule notes; checks with no occurrences go to `general`.
  - `RuleNoteIcon({ notes, onAction })` renders one icon per row next to the output markers, same size/style as the C marker: amber `TriangleAlert` if any warning else `StickyNote` (info); hover, click or focus+Enter opens a Popover listing each note's message, detail, and an action link ("Set values" for organisation-value, "See what changed" linking the rule's history for release changes, when available).
  - A legend under each rules panel: "C In the compliance policy · note icon Note · warning icon Needs attention" (only the icons in use).
  - Side panel: replace the expandable checks list with a summary: "No problems that block the download" plus counts ("N rules need a value · N rules have notes"), the `general` checks as single lines, and a "Show only rules with notes" toggle that filters every rules panel to rows with notes.

- [ ] **Step 1: Write failing tests**: unit `turns occurrences into per-rule notes`, `keeps rule-less checks as general`, `warning wins the icon when a rule has both`; e2e `note icon opens a popover` (800-53 Moderate run: a row's note icon shows "Changed in the newest release"), `show only rules with notes filters the list`, generate-checks spec updated to find the warning on the rule row.
- [ ] **Step 2: Run** - expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** unit + touched e2e - expect PASS; screenshots of a row popover and the side summary at 375px and 1280px, read them.
- [ ] **Step 5: Commit** `feat: show Generate review notes on the rule rows` and push.

### Task 8: Clickable progress steps

**Files:**
- Modify: `webui/src/logic/generate/wizardState.ts`, `webui/src/components/generateWizard/WizardProgress.tsx`, `webui/src/views/GenerateView.tsx`
- Test: `webui/src/logic/generate/wizardState.test.ts`, `webui/e2e/generate-wizard.spec.ts`

**Interfaces:**
- Produces: `type StepState = 'done' | 'current' | 'available' | 'locked'`; `stepStates(steps: readonly WizardStep[], current: WizardStep, completion: { outputsChosen: boolean; coverageHasRules: boolean }): Record<WizardStep, StepState>` - a step before `current` is `done`; a later step is `available` only when every gate before it holds (`outputs` gate: outputsChosen; `cover` gate: coverageHasRules; `values` never gates), else `locked`. `WizardProgress` renders `done`/`available` steps as buttons calling `setStep`, `locked` as text with `aria-disabled="true"`, the current with `aria-current="step"`; the compact narrow form makes "Step N of M · label" open a small list of the same steps.

- [ ] **Step 1: Write failing tests**: unit `marks earlier steps done and later steps available when complete`, `locks later steps when an earlier step is incomplete`; e2e `progress steps jump back` (from review click "What to create" → step 1 with choices kept; "Review & download" locked on step 1 with no outputs).
- [ ] **Step 2: Run** - expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun run test`, lint, tsc and the FULL e2e suite (`PLAYWRIGHT_BASE_URL=http://localhost:5199 bun run test:e2e`, ~20 minutes, background) - expect PASS; screenshots of the progress bar (desktop and narrow) read.
- [ ] **Step 5: Commit** `feat: jump between Generate steps from the progress bar` and push.

## Progress log

- 2026-12-09: Round 2 design approved and committed (`15e6f5f94 docs: design round 2 of the Generate wizard`); this plan written.
- 2026-12-09: Tasks 1 and 2 - theme preference and page size moved out of the URL, Settings panel replaces the header export/import and Generate button. Commits: `e36d35312 feat: remember theme preference and page size outside the URL`, `87be26c26 feat: move export, import and display options into a Settings panel`.
- 2026-12-09: Tasks 3 to 6 - scope by frameworks narrowed by benchmarks, real framework choices in wizard state, the rebuilt cover step, and manual controls shown only as automatable. Commits: `49bf67af7 feat: scope Generate by frameworks narrowed by benchmarks`, `65481a6a3 feat: choose real frameworks in Generate wizard state`, `efa8f87b4 feat: pick frameworks then benchmarks on the Generate cover step`, `0c821d85e fix: make the Generate step 2 framework rows add up to the total`, `07462f7a9 feat: show manual controls only as automatable in Generate`.
- 2026-12-09: User requests added mid-run: grouped framework rows with an "Overlap" row (`4f541932f feat: group step 2 framework rows and mark the overlap clearly`); Set values cards with revert, one open card and Default / preset / Custom labels (`d5d72949e feat: revert, collapse and label edited values in the Generate wizard`, `d255c6d19 fix: stable card header, needed styling and preset label in Generate values step`); pointer-open focus and the review-step scroll fix, caused by absolutely positioned sr-only spans escaping a non-positioned scroll container (`dcd1f5e00 fix: focus value fields on open and stop the review step scrolling past its footer`).
- 2026-12-09: Tasks 7 and 8 - review notes as icons on rule rows with a filter, clickable progress steps. Commits: `88d820d46 feat: show Generate review notes on the rule rows`, `9c328fd74 fix: remove the unused checks panel and name the note popover`, `8dee1ded5 feat: jump between Generate steps from the progress bar`.
- 2026-12-09: User requests after Task 8: warnings for rules the generator rejects, kept in their framework panel, with "Include for all macOS versions" for rules mSCP maps to no version ("can't be generated" reserved for hard failures); a coverage summary side sheet replacing the automatable-controls panel; loading indicators; framework chips in the review "Covering" strip; keyboard focus and locked-step announcement fixes; user's own copy fix to the benchmarks help. Commits: `1bb0ac537 feat: warn about rules that can't be generated and allow including them for all macOS versions`, `926a03581 fix: keep keyboard focus on the Set values chip and Change, announce locked steps`, `b68978dc8 feat: coverage summary sheet, covering chips, loading indicators and one-tick warning rules`, `f730b880a chore: take BenchmarkChips.tsx back out of the previous commit`, `d9f1f24d8 fix: clarify the Generate benchmarks help text`. Per-task reviews stopped after Task 8 at the user's request (one review per batch).
- 2026-12-09: Final whole-round review: ready with fixes (notes counted on manual controls not shown as rows; warning count vs filter; several count and copy mismatches). Fix wave landed, plus user requests made during it: a notes row with a blue notepad icon in the summary, a "Not in download" legend line with a reasons tooltip that filters the rules, and side panels aligned with the first panel on the review and cover steps. Commits: `d07a6165d fix: disable include-for-all-versions for rules with no default check to run`, `123819445 chore: drop unused startFromSelection and the duplicate coverage sheet aria-label, note the relative scroll-container rule`, `5f4ebfd55 fix: make the review summary counts, legend and labels match the rows listed`, `34116aa24 feat: notes summary row, Not in download filter and aligned side panels on the review and cover steps`. Full e2e before the last commit: 361 passed, 16 failed only under 6-worker load (all pass alone); generate specs re-run after it.
- 2026-12-09: User requests after the final review: Change on a review row opens a popover to edit organisation values in place (`9ee947053 feat: edit organisation values in place on the Generate review step`), and the downloaded zip name carries a short content hash (`113b22fc7 feat: add a short content hash to the downloaded bundle name`).
- 2026-12-10: User request: the "N rules have warnings" and "N rules have notes" summary lines on the review step are now buttons that select the matching "Which rules to show" filter, like the "Not in the download" legend line. Commit: `feat: filter review rules from the warnings and notes summary lines`.
