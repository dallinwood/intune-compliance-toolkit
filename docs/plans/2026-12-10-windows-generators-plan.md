# Windows generators and platform groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Windows custom compliance and Windows Remediations generators, with platforms and their supported outputs defined in a hand-edited `baselines/_platforms.json` instead of code.

**Architecture:** A platform-group config is loaded at startup next to the manifest and installed as module state (the `setRuleOverlays` pattern), so `generatedCheckItem` and friends keep their signatures. Generators are keyed by output and Intune platform (`macos` / `windows`); whether a group offers an output comes from the config. Windows rules get a PowerShell plan (check script, fix script, values substituted) and two script writers; chunk packing becomes subsection-aware and names part ranges for every platform.

**Tech Stack:** React 19 + TypeScript, Vitest, Playwright, Bun scripts; Python 3.15 + jsonschema + pytest for the library validator.

**Spec:** `docs/superpowers/specs/2026-12-10-windows-generators-design.md`

## Global Constraints

- No code path may name a source (`mscp`, `lockdown_cis_windows11`, `asd_ism`, ...) to decide what a platform, framework list or output covers. Platform membership comes only from `_platforms.json` terms matched against rule applicability.
- Term semantics: a term is a version key exactly as `versionKey(target, version)` writes it (`"Windows 11"`) or a bare target (`"macOS"`) matching every version of it.
- Initial `_platforms.json`: macOS `{ id: "macos", label: "macOS", terms: ["macOS"], intune_platform: "macos", outputs: { compliance: ["bash", "zsh"] }, system_context_markers: [] }`; Windows `{ id: "windows", label: "Windows", terms: ["Windows 11", "Windows 10"], intune_platform: "windows", outputs: { compliance: ["powershell"], remediation: ["powershell"] }, system_context_markers: ["HKCU:", "HKEY_CURRENT_USER"] }`. Keep the ids `macos` and `windows` (no wizard state migration).
- Configuration profiles stay Unsupported for every platform.
- Everything runs as SYSTEM. Never emit "run as logged-on user".
- Intune limits (Microsoft Learn, 2026-12-10): 200 remediation script packages per tenant; detection output max 2,048 characters; custom compliance: one discovery script per policy, 1 MB, 10 minutes, single-line compressed JSON; rules JSON 100 rules / 100 KB.
- Generated scripts relaunch in 64-bit PowerShell when started 32-bit; `.ps1` files are UTF-8 without BOM; a non-ASCII organisation value in a PowerShell rule is reported invalid: "Windows scripts need plain ASCII text in organisation values."
- Warning copy (exact): rule note "Runs as SYSTEM, so it can't check or change the signed-in user's setting."; output description / README line for an included one "Evaluated as SYSTEM: reads and changes the SYSTEM account's own user settings, not the signed-in user's."; packaging warning "Intune allows 200 remediation script packages per tenant, including ones already there." followed by "This creates N packages."
- Split parts name their range: file/package base name `...-<section>-part<N>-<firstId>-to-<lastId>` (ids made file-safe: any char outside `[A-Za-z0-9._-]` becomes `_`), README / description "Section <section>, part <N> of <M>: rules <firstId> to <lastId>".
- Splits never cut a lowest-level subsection (full `section_path`) unless that subsection alone exceeds the cap; in that case the existing even split applies inside it.
- Commit style `type: summary`, no Co-Authored-By or AI attribution. Push after each commit (branch `macos-compliance-framework-rebase`). Add a Progress log entry to this plan per task.
- Coordinator owns the dev server on port 5199; subagents use `PLAYWRIGHT_BASE_URL=http://localhost:5199` and never start or stop it. Typecheck with `node_modules/.bin/tsc.exe -b` from `webui/`.
- Never run a generated remediation (fix) script on this machine. Only discovery/detection scripts with fake rules in tests.

## Review Focus

- A future source whose rules say `Windows 11` appears on step 2 with no code change -> Task 2 test `a new source with matching targets is on the platform`.
- Windows Server rules (`Windows Server-2022`) never appear under Windows -> Task 2 test `server versions are not matched by Windows terms`.
- A rule script that calls `exit 1` inside a combined script must not end the whole discovery script -> Task 4 PowerShell smoke test with a failing fake rule followed by a passing one.
- A section split exactly at a cap must still keep a subsection whole -> Task 3 test `ends a part early rather than splitting a subsection`.
- Ordering `18.9` before `18.10` (natural, not lexical) so ranges read correctly -> Task 3 test `orders rule ids naturally within a group`.

---

### Task 1: `_platforms.json`, schema and validator

**Files:**
- Create: `baselines/_platforms.json`, `baselines/_platforms.schema.json`
- Modify: `tools/validate_library.py`
- Test: `tests/test_library_schema.py`

**Interfaces:**
- Produces: the file shape in Global Constraints. Schema: `schema_version` const 1; `platforms` array of objects with required `id` (pattern `^[a-z0-9_]+$`), `label`, `terms` (non-empty unique strings), `intune_platform` (enum `macos`, `windows`), `outputs` (object, keys enum `compliance`, `configuration`, `remediation`, values non-empty arrays of strings), `system_context_markers` (array of strings); `additionalProperties: false`.
- Python: `PLATFORMS_FILE_NAME = "_platforms.json"`, `platform_consistency_errors(platforms_file: dict) -> list[str]` (duplicate ids, a term in two groups), called from `validate_library` like `_validate_vocabulary`.

- [ ] **Step 1: Failing tests** `test_committed_platforms_file_is_valid`, `test_platforms_schema_rejects_unknown_output` (`outputs: {"profiles": [...]}`), `test_platform_consistency_reports_duplicate_ids`, `test_platform_consistency_reports_a_term_in_two_groups` (expected message contains `term 'Windows 11' is listed under both 'windows' and 'win'`).
- [ ] **Step 2:** `python -m pytest tests/test_library_schema.py -k platforms -q` -> FAIL.
- [ ] **Step 3:** Add the files and validator code.
- [ ] **Step 4:** Same command -> PASS; `python tools/validate_library.py` -> exit 0.
- [ ] **Step 5:** Commit `feat: describe Generate platforms in a hand-edited platforms file`.

### Task 2: Platform groups in the web UI, no source names in code

**Files:**
- Create: `webui/src/types/platforms.ts`, `webui/src/logic/platformGroups.ts` (parse, term matching, module state), `webui/src/data/platforms.ts` (fetch)
- Modify: `logic/generate/platforms.ts`, `logic/generate/registry.ts`, `logic/generate/macosCompliance.ts`, `logic/generate/frameworkCatalog.ts`, `logic/generate/scope.ts`, `logic/generate/wizardState.ts`, `logic/checkPlan.ts`, `logic/odv.ts`, `logic/fileReferences.ts`, `logic/manualAttestationReport.ts`, `data/ruleRows.ts`, `components/rules/RuleCheckSection.tsx`, `components/generateWizard/{OutputsStep,CoverStep,ReviewStep}.tsx`, `views/GenerateView.tsx`
- Test: `logic/platformGroups.test.ts`, existing tests of the modified modules

**Interfaces:**
- Produces (`logic/platformGroups.ts`):
  - `interface PlatformGroup { id: string; label: string; terms: string[]; intunePlatform: 'macos' | 'windows'; outputs: Partial<Record<GenerateOutput, string[]>>; systemContextMarkers: string[] }`
  - `parsePlatformsFile(value: unknown): { groups: PlatformGroup[] } | { error: string }`
  - `setPlatformGroups(groups: PlatformGroup[]): void`, `platformGroups(): readonly PlatformGroup[]`, `platformGroupById(id: string): PlatformGroup` (throws `Unknown platform: "<id>".`)
  - `groupMatchesVersionKey(group, target: string, version: string | null): boolean`, `isRowOnGroup(row: RuleRow, group): boolean` (via `row.applicability`), `groupTargets(group): string[]` (bare target names, e.g. `["Windows"]`)
  - `scriptLanguagesOf(group): ReadonlySet<string>` (union over outputs)
  - `generatedCheckItem(rule)` (moved semantics, same signature in `checkPlan.ts`): first check item, over the targets of whichever group the rule is on, in that group's script languages. `GENERATED_TARGET` and `GENERATED_LANGUAGES` are deleted; every caller uses the rule's group.
- `data/platforms.ts`: `fetchPlatforms(): Promise<{ groups: PlatformGroup[]; warning: string | null }>`; a missing/broken file yields `groups: []` and warning `Generate platforms could not be loaded (<reason>), so nothing can be generated.` Loaded in `data/ruleRows.ts` beside the manifest and installed with `setPlatformGroups` before rows are built; `coveredVersions` becomes `Record<string, string[]>` keyed by group id.
- `logic/generate/platforms.ts`: keep `GenerateOutput`, `GENERATE_OUTPUTS`, `GENERATE_OUTPUT_LABELS`; `GeneratePlatformId = string`; remove `GENERATE_PLATFORMS`, `sourceNames`, `platformById` (callers use `platformGroups()` / `platformGroupById`).
- `registry.ts`: `Generator.platform` becomes `intunePlatform: 'macos' | 'windows'`; `generatorFor(output, platformId)` returns the generator whose output and intune platform match **and** only when `platformGroupById(platformId).outputs[output]` exists; `isOutputSupported(output)` = some group supports it. `GeneratorContext` gains `platform: PlatformGroup`.
- `frameworkCatalog.ts`: platform frameworks = sources with at least one row on the group; control frameworks = sources whose rows all have no target (`targetKeys` all `NO_TARGET_KEY`). `CONTROL_FRAMEWORK_SOURCES` is deleted.
- macOS wording that names the platform (e.g. "Include for all macOS versions") stays, since mSCP-only states only arise for macOS; do not generalise copy in this task.

- [ ] **Step 1: Failing tests** in `platformGroups.test.ts`: `bare target term matches every version` (`macOS 15.0`, `macOS 27.0`), `version key term matches only that version`, `server versions are not matched by Windows terms` (`Windows Server-2022` false), `a new source with matching targets is on the platform` (row from source `acme_windows` with applicability `Windows 11` -> true), `parse rejects an unknown intune platform`, `generatedCheckItem picks the first item in a group language` (Windows rule with `goss` then `powershell` items -> the powershell one). Update `frameworkCatalog.test.ts`: `control frameworks are the sources with untargeted rules` and `platform frameworks come from rows on the group`.
- [ ] **Step 2:** `bun run test -- platformGroups frameworkCatalog` -> FAIL.
- [ ] **Step 3:** Implement; switch every caller; the wizard lists platforms from `platformGroups()` in file order. Tests that relied on module constants call `setPlatformGroups` with the committed file's groups in a shared fixture (`logic/testPlatformFixtures.ts`).
- [ ] **Step 4:** `bun run test` all green; `node_modules/.bin/tsc.exe -b`; `bun run lint`. macOS compliance zips for the existing generate e2e are unchanged (run `bun run test:e2e -- generate-wizard generate-checks`).
- [ ] **Step 5:** Commit `refactor: read Generate platforms from the platforms file instead of source names`.

### Task 3: Subsection-aware packing with named ranges

**Files:**
- Modify: `logic/chunking.ts`, `logic/bundleFiles.ts`, `logic/generate/macosCompliance.ts`
- Test: `logic/chunking.test.ts`, `logic/bundleFiles.test.ts`

**Interfaces:**
- `GeneratableRule` gains `sectionPath: string[]` and `upstreamId: string` (`rule.source.upstream_rule_id`); `plan` becomes `GeneratedPlan = RuleCheckPlan | PowerShellRulePlan` (Task 4 defines `PowerShellRulePlan`; here add the union with `kind: 'shell'` on `RuleCheckPlan` and let Task 4 add the other member).
- `Chunk` gains `partCount: number`, `firstRuleId: string`, `lastRuleId: string` (upstream ids).
- `packChunks(rules, index, options: PackOptions)`: `PackOptions` gains required `scriptFor: (rules: GeneratableRule[]) => string` (used for the script-size cap; macOS passes the bash writer) and optional `groupId: string`.
- `bundleBaseName(chunk: Chunk, platformId: string): string` -> `${platformId}-${source}-${release}-${section}` plus `-part${n}-${first}-to-${last}` when split.
- `partDescription(chunk: Chunk): string | null` -> `Section 18, part 2 of 4: rules 18.4.1 to 18.9.12`, null when not split.
- Algorithm: sort a group's rules by `compareNatural` on upstream id; cut into blocks of consecutive rules sharing the full `sectionPath`; fill parts greedily by whole blocks; a block that does not fit alone is split with the existing `packGroup` even split; a block that fits alone but not in the current part starts a new part.

- [ ] **Step 1: Failing tests:** `ends a part early rather than splitting a subsection` (cap 5; blocks of 3, 3 -> parts [3],[3], not [5],[1]); `splits a subsection only when it alone exceeds the cap` (one block of 12, cap 5 -> 4+4+4); `orders rule ids naturally within a group` (`18.9.1` before `18.10.1`); `names a split part with its range` (`macos-mscp-2.0-auditing-part2-audit_a-to-audit_z` style, and `windows-lockdown_cis_windows11-3.0.3-18-part1-18.1.1.1-to-18.4.7`); `partDescription` exact text; `an unsplit chunk keeps its plain name`.
- [ ] **Step 2:** `bun run test -- chunking bundleFiles` -> FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `bun run test`, tsc, lint green; update any existing expectation whose part split changed only because of the boundary rule (note each in the commit body).
- [ ] **Step 5:** Commit `feat: split Generate policies at subsection boundaries and name each part's range`.

### Task 4: Windows PowerShell plan and Windows compliance generator

**Files:**
- Create: `logic/powershellPlan.ts`, `logic/scriptGen/windowsDiscovery.ts`, `logic/scriptGen/powershellRunner.ts` (shared runner lines), `logic/generate/windowsCompliance.ts`
- Modify: `logic/generate/registry.ts` (register), `logic/bundleFiles.ts` (Windows compliance files), `logic/odv.ts` (`odvSubstitutionMode` uses the generalised `generatedCheckItem`)
- Test: `logic/powershellPlan.test.ts`, `logic/scriptGen/windowsDiscovery.test.ts`, `logic/scriptGen/windowsDiscovery.smoke.test.ts`, `logic/generate/registry.test.ts`

**Interfaces:**
- `interface PowerShellRulePlan { kind: 'powershell'; id: string; title: string; settingName: string; checkScript: string; fixScript: string | null; odvValues: OdvValues; touchesUserSettings: boolean }`
- `planPowerShellRule(rule: Rule, group: PlatformGroup, output: GenerateOutput, odvValues: OdvValues): PowerShellRulePlan | { problem: string }` - check item via `generatedCheckItem`; fix = first `rule.remediation[target].steps` entry in the group's `outputs[output]` languages (required only for `remediation`, problem `This rule has no fix script in a supported language.`); values substituted as text: number bare, string with `'` doubled (CIS strings sit inside single quotes); non-ASCII value -> the Global Constraints problem; `touchesUserSettings` = check or fix contains a group marker (case-insensitive). A script containing a line that starts with `'@` -> problem `This rule's script can't be embedded (it contains a here-string terminator).`
- `generateWindowsDiscoveryScript(plans: PowerShellRulePlan[]): string`: 64-bit relaunch header; each rule's script embedded in a single-quoted here-string, written to a fresh temp folder as `<settingName>.ps1` and run with `& $path`, reading `$LASTEXITCODE` (0 -> `$true`, anything else or a thrown error -> `$false`); always reports every setting; temp folder removed in `finally`; last line `return $hash | ConvertTo-Json -Compress` where `$hash` is ordered.
- Rules JSON entry for a PowerShell plan: `SettingName` = settingName, `Operator` `IsEquals`, `DataType` `Boolean`, `Operand` `true`, `Title` = rule title, `Description` = first paragraph of discussion (Task 6 adds the "Evaluated as SYSTEM" prefix for included user-setting rules).
- Files: `compliance/<baseName>-discovery.ps1`, `compliance/<baseName>-rules.json`, `compliance/README.md` (per policy: name = baseName, description incl. `partDescription`, settings: "Run this script using the logged on credentials: No", "Enforce script signature check: No", "Run script in 64 bit PowerShell Host: Yes").
- `windowsComplianceGenerator: Generator` (`output: 'compliance'`, `intunePlatform: 'windows'`); `canGenerateRow(row)` = automated, on the group, `checkTypes` intersects `outputs.compliance`.

- [ ] **Step 1: Failing tests:** plan picks first powershell check; number value bare and string value with `O'Brien` -> `O''Brien`; non-ASCII value -> problem text; marker detection true for `HKCU:\Software`; discovery script contains `SysNative`, `ConvertTo-Json -Compress` and one here-string per rule; registry offers compliance on windows and macos, remediation on neither yet.
- [ ] **Step 2: Smoke test** `windowsDiscovery.smoke.test.ts` (skipped via `describe.skipIf(process.platform !== 'win32')`): writes a generated script for three fake plans (`exit 1`, `exit 0`, `throw 'x'`) to a temp dir, runs `powershell.exe -NoProfile -ExecutionPolicy Bypass -File`, asserts stdout is one line parsing to `{ fake_fail: false, fake_pass: true, fake_throw: false }`.
- [ ] **Step 3:** `bun run test -- powershellPlan windowsDiscovery registry` -> FAIL; implement; -> PASS.
- [ ] **Step 4:** Full `bun run test`, tsc, lint.
- [ ] **Step 5:** Commit `feat: generate Windows custom compliance policies from rule check scripts`.

### Task 5: Windows Remediations generator

**Files:**
- Create: `logic/scriptGen/windowsRemediation.ts`, `logic/generate/windowsRemediation.ts`, `logic/generate/remediationPackages.ts`
- Modify: `logic/generate/registry.ts`, `logic/generate/wizardState.ts` (`remediationPackaging: 'section' | 'rule'`, default `'section'`), `logic/generate/registry.ts` `GeneratorContext` (`remediationPackaging`)
- Test: `logic/scriptGen/windowsRemediation.test.ts`, `logic/scriptGen/windowsRemediation.smoke.test.ts`, `logic/generate/remediationPackages.test.ts`

**Interfaces:**
- `interface RemediationPackage { baseName: string; description: string; plans: PowerShellRulePlan[] }`
- `remediationPackages(rules: GeneratableRule[], packaging: 'section' | 'rule', index: VocabularyIndex, platformId: string): RemediationPackage[]` - `section` reuses `packChunks` (Task 3) with the remediation script writer as `scriptFor`; `rule` gives one package per rule named `${platformId}-${source}-${release}-${fileSafe(upstreamId)}`.
- `countRemediationPackages(...)` same arguments, returns the length (used by the UI).
- `generateDetectionScript(plans)`: runs each check as in Task 4; prints `Not compliant (N): id1, id2, ...` trimmed so the whole line is at most 2,048 characters, ending `+K more` when trimmed; exit 1 when any failed, else prints `Compliant (N settings)` and exit 0. For a single plan, the check's own exit code and output pass through.
- `generateRemediationScript(plans)`: for each rule, run check; when it fails run fix then check again; print `Fixed N, still failing M: ids...` (same 2,048 trim); exit 0 when none still failing, else 1. No reboot commands.
- Files: `remediations/<baseName>/detect.ps1`, `remediations/<baseName>/remediate.ps1`, `remediations/README.md` (per package: name, description incl. `partDescription`, rule list, settings "Run this script using the logged-on credentials: No", "Enforce script signature check: No", "Run script in 64-bit PowerShell: Yes").
- `windowsRemediationGenerator` (`output: 'remediation'`, `intunePlatform: 'windows'`), `canGenerateRow` adds `remediationTypes` intersecting `outputs.remediation`.

- [ ] **Step 1: Failing tests:** section packaging of 317 fake rules in 40 subsections gives parts that never cut a subsection; rule packaging count equals rule count; detection output trim: 300 ids -> length <= 2048 and ends with `more`; remediation script never contains `Restart-Computer` or `shutdown`.
- [ ] **Step 2: Smoke test** (win32 only): detection script for fake plans (`exit 1`, `exit 0`) -> exit code 1 and output `Not compliant (1): fake_fail`. Do not execute `remediate.ps1`.
- [ ] **Step 3:** Implement -> PASS. Full test, tsc, lint.
- [ ] **Step 4:** Commit `feat: generate Windows Remediations packages per section or per rule`.

### Task 6: User-setting rules under SYSTEM

**Files:**
- Modify: `logic/generate/downloadPlan.ts`, `logic/generate/wizardState.ts` (`includeUserSettingRuleIds: string[]`, pruned like `includeAllVersionsRuleIds`), `logic/generate/registry.ts` (`GeneratorContext.includeUserSettingRuleIds: ReadonlySet<string>`), `logic/generate/ruleNotes.ts`, `components/generateWizard/ReviewStep.tsx`, `views/GenerateView.tsx`
- Test: `logic/generate/downloadPlan.test.ts`, `logic/generate/ruleNotes.test.ts`, `e2e/generate-wizard.spec.ts`

**Interfaces:**
- `CannotGenerateNote.canIncludeAllVersions: boolean` becomes `includeChoice: 'all-versions' | 'user-settings' | null`.
- A Windows plan with `touchesUserSettings` and not in `includeUserSettingRuleIds` classifies as manual with reason = the exact rule-note line, `includeChoice: 'user-settings'`; the review row offers a checkbox "Include anyway" in the same place as "Include for all macOS versions"; Not-in-download reasons count them as `N run as SYSTEM and can't read the signed-in user's settings`.

- [ ] **Step 1: Failing tests:** downloadPlan leaves out a HKCU rule by default with `includeChoice: 'user-settings'`; including it generates it and its rules JSON description starts with "Evaluated as SYSTEM:"; wizard state prunes the id when out of scope.
- [ ] **Step 2:** Implement -> PASS; e2e `HKCU rule shows a warning and Include anyway adds it` on Windows CIS.
- [ ] **Step 3:** Commit `feat: warn about and leave out user-setting rules that run as SYSTEM`.

### Task 7: Outputs step packaging choice and review count

**Files:**
- Modify: `components/generateWizard/OutputsStep.tsx`, `components/generateWizard/ReviewSidePanel.tsx`, `components/generateWizard/ReviewStep.tsx`, `views/GenerateView.tsx`
- Test: `e2e/generate-wizard.spec.ts`

**Interfaces:**
- On the Outputs step, when Remediation scripts is ticked: radio group "How to package remediations" with "One package per section" (default) and "One package per rule", the warning line under it (Global Constraints copy); "This creates N packages." appears on review in the side panel output row, amber when N > 200. Never blocks download.
- Side panel output row for remediation: "R" marker, label "Remediation scripts", subtitle "Detection + remediation script per package".

- [ ] **Step 1:** e2e: `Windows offers compliance and remediation, macOS remediation is unsupported`; `configuration profiles are unsupported everywhere`; `per-rule packaging shows the package limit warning in amber`; `Windows download holds compliance and remediations folders` (zip entries under `compliance/` and `remediations/`, README present, a split part name contains `-to-`).
- [ ] **Step 2:** Implement -> e2e pass (`bun run test:e2e -- generate-wizard`), screenshots at 375px and 1280px of Outputs step with remediation ticked and the review side panel, read them.
- [ ] **Step 3:** Commit `feat: choose remediation packaging and show the package count in Generate`.

### Task 8: Rule details pane on the review step (user request, 2026-12-10)

**Files:**
- Create: `components/generateWizard/ReviewRuleWindow.tsx`
- Modify: `components/generateWizard/ReviewStep.tsx` (and the rule row component it renders)
- Test: `e2e/generate-wizard.spec.ts`

**Interfaces:**
- On every review rule row the title becomes a button (keyboard focusable, same text styling plus underline on hover) that opens an in-page window (a centred modal dialog, about 90vw up to 72rem wide and 85vh tall, full screen on phones, header fixed and body scrolling) so PowerShell blocks stay readable.
- Sheet content, top to bottom: the rule title and upstream id; a "Review notes" block listing the same notes and warnings the row's note popover shows (with the same icons and any action link), plus which outputs the rule goes into (C / R markers) or why it is not in the download; then the existing `RuleDetailPanel` (`nested`) so check and fix scripts, values and references come from the existing view. No new rule renderer.
- Ruling: reuse `RuleDetailPanel` rather than a review-only view, so the pane never drifts from the Frameworks tab, and the review-specific part is only the notes block.
- Closing: Escape, the close button, or clicking outside; focus returns to the title button. Opening another rule's title replaces the window content.

- [ ] **Step 1:** e2e `pressing a review rule title opens its details pane` (macOS mSCP run: click a title, window shows the title, the "Review notes" heading and the check script section; Escape closes and focus returns) and `a HKCU warning rule's pane shows the SYSTEM warning` (Windows CIS run, exact warning copy visible in the window).
- [ ] **Step 2:** Implement -> e2e pass; screenshots at ~375px and ~1280px, read them.
- [ ] **Step 3:** Commit `feat: open a rule details pane from the Generate review step`.

## Progress log

- 2026-12-10: Design approved and committed (`56028e95b docs: design Windows generators and configurable platform groups`); this plan written.
- 2026-12-10: Task 1 done: added the hand-edited `baselines/_platforms.json`, its schema and validator checks (`feat: describe Generate platforms in a hand-edited platforms file`).
- 2026-12-10: Task 2 done: the web UI loads platform groups from `_platforms.json` and every Generate source-name and macOS-target constant is gone; control frameworks are sources with untargeted rules (custom content gives some ISM rules a Windows target), listed in manifest order (`refactor: read Generate platforms from the platforms file instead of source names`).
- 2026-12-10: Task 3 done: Generate packing cuts only at lowest-level subsection boundaries, orders rules naturally by upstream id, and names each split part's rule range (`a4195c863 feat: split Generate policies at subsection boundaries and name each part's range`).
- 2026-12-10: Task 2 checkpoint fixes: check-item choice, listed versions and ODV mode take the chosen platform (and output languages) explicitly, generators and the values step pass it; `groupTargets` also offers a spaced term as a bare target; the UI parser rejects a term under two platforms (`fix: pass the chosen platform explicitly when picking checks and values`).
- 2026-12-10: Task 4 done: Windows rules plan into PowerShell (first powershell check and fix, values written in with single quotes doubled, non-ASCII refused, HKCU marker flagged) and the Windows custom compliance generator writes a 64-bit-relaunching discovery script, Boolean rules JSON and an import README per policy under `compliance/`; the smoke test runs a generated script in real Windows PowerShell (`feat: generate Windows custom compliance policies from rule check scripts`).
- 2026-12-10: Task 5 done: the Windows Remediations generator writes a detect.ps1 and remediate.ps1 per package under `remediations/` (per section using the compliance packing, or per rule) with an import README; detection names failing rules within Intune's 2,048 character output, remediation fixes only failing rules and never restarts; `remediationPackaging` is in wizard state and the generator context with no UI control yet (`feat: generate Windows Remediations packages per section or per rule`).
- 2026-12-10: Task 6 done: Windows rules that touch the signed-in user's settings (HKCU) get a warning, are left out by default and offer "Include anyway" in the review (`includeChoice` replaces `canIncludeAllVersions`); included ones are prefixed "Evaluated as SYSTEM: ..." in the rules JSON and the remediation README; also fixed the step 1 e2e that still expected Remediation scripts to be unsupported (`feat: warn about and leave out user-setting rules that run as SYSTEM`).
- 2026-12-10: Task 7 done: the Outputs step offers "How to package remediations" (one per section or per rule) with the 200-package warning, and the review side panel's Remediation scripts row shows "This creates N packages." in amber above 200; new e2e covers platform support pills and the Windows download's `compliance/` and `remediations/` folders (`feat: choose remediation packaging and show the package count in Generate`).
- 2026-12-10: Task 8 done: a review rule's title is a button that opens an in-page window (about 90vw up to 72rem, full screen on phones) with the rule's review notes, outputs or left-out reason, then the existing nested rule details; the note list is shared with the note popover (`feat: open a rule details pane from the Generate review step`).
- 2026-12-10: Final review fix wave: PowerShell values are escaped per the ODV's declared quoting (unquoted allows whole numbers only), a check that compares a value or has by-version branches and non-ASCII scripts are refused, discovery ignores fix-script problems, Windows scripts and READMEs carry a data-driven licence notice from the manifest, single-rule detection exits 1 for any failing check, detection output lists upstream ids, the review window no longer repeats the SYSTEM reason, "With notes" counts info notes only, and the review title button has aria-haspopup (`fix: harden Windows script generation and review details after the final review`).
