# Generate wizard - design

Date: 2026-12-08
Status: approved 2026-12-08 (reviewed by a builder check; user answered
the ODV and default-on questions, and approved the Set values step)

## Intent

The rules and coverage screens have been reworked; the "Review & generate"
screen has not, and it is now the part of the web UI that lags behind. It
also only works one way: tick rules by hand, then download a macOS
compliance bundle.

The goal is a single, friendly, full-page **Generate** flow where a user can
say "Essential Eight ML1, macOS" (or several frameworks at once) and have
every automatable rule that supports those frameworks loaded for them -
including rules reached through other frameworks' controls - without
selecting rules one at a time. They can then drop whole linked frameworks or
single rules, and download files ready to import into Intune.

This project builds the flow and the plumbing for several output types. It
ships with exactly one working generator - today's macOS compliance bundle.
Further generators (Windows remediation, Windows compliance, macOS
configuration profiles, macOS remediation) are separate follow-up projects
that plug into it.

## Goals

- A new full-page **Generate** view with a three-step wizard, plus a
  conditional fourth:
  1. What to create (outputs)
  2. What to cover (platform + frameworks, or "my selected rules")
  3. Set values (only when the loaded rules take organisation values)
  4. Review & download (builder)
- Multi-select outputs and multi-select frameworks.
- Framework mode resolves rules automatically: rules carrying the chosen
  benchmark directly, plus automated rules that `supports` the chosen
  benchmark's manual controls, directly or through other frameworks.
- Linked frameworks are listed separately, each with an on/off switch for the
  whole framework and per-rule untick.
- A wizard option to also follow `related` mappings, off by default.
- Only rules that can be generated for the chosen outputs and platform are
  generated. Manual controls are listed as "not generated" and go into the
  existing manual-attestation checklist.
- An output/platform pair with no generator is shown as **Unsupported**:
  greyed out and not selectable.
- Built so later mapping work (e.g. Windows CIS to ISM, which the user will do
  themselves) makes more rules appear with no code change.
- Built so each later generator is "register one more generator", with no
  wizard UI change.

## Non-goals (this project)

- Any new generator. Windows remediation, Windows compliance, macOS
  configuration profiles and macOS remediation each get their own project
  later.
- Linux generators of any kind (user decision: not for now).
- Windows Server benchmarks (2019/2022/2025). They are not offered in
  Generate at all for now; the Windows platform means Windows 11 only.
- New mappings (e.g. Windows CIS to ISM / Essential Eight).
- Changing how the generated macOS compliance bundle looks inside the zip.

## Anti-goals

- Framework mode must never add rules to the user's hand-picked rule
  selection. The two modes are independent. (Organisation values are the one
  exception: they are saved the way the Rules tab saves them - see State.)
- No output, platform or framework may look selectable and then produce
  nothing or fail at the end. If it cannot be generated, it is visibly
  Unsupported or visibly empty before the user commits to it.
- Do not lose what today's Review & generate screen protects against: the
  release checks, custom-change checks, blocked rules and the
  manual-attestation report must all still apply.

## Constraints and facts the design rests on

- Web UI: React + TypeScript + Tailwind + shadcn components, zustand stores
  (persisted with `zustand/middleware` `persist`), Vitest for `logic/*`,
  Playwright for e2e. See `webui/` and the project `CLAUDE.md` (Playwright and
  screenshot check required for visual changes; shared dev server on 5199).
- Views are registered in `webui/src/views/viewRegistry.tsx`; adding a view is
  one entry plus its id in `scripts/route-pages.mjs` (a test keeps them in
  step).
- Today's Review & generate is local state inside `AppShell`
  (`isReviewingSelection`), opened from the `SelectionToolbar` "Generate"
  button. It is implemented by `components/generate/*`,
  `logic/generateReview.ts`, `logic/generateChecks.ts`,
  `logic/supportingChecks.ts`, `state/supportingChecksStore.ts`.
- Mappings have three directions: `supports`, `supported-by`, `related`
  (`logic/indirectMappings.ts`). A path may contain at most one `related` hop
  (`canExtendPath`). `supportChain` already walks control-to-supporter paths.
- Frameworks in the wizard are **benchmarks** as carried on `RuleRow.benchmarks`
  (vocabulary `benchmarks`: e.g. "Essential Eight ML1", "ISM PROTECTED",
  "800-53 Moderate", "CIS Level 1"). Essential Eight levels are benchmark tags
  on ISM controls, which are manual.
- Current mappings into ISM come only from mscp (macOS) and E4EIT; nothing
  maps Windows CIS to ISM/E8 yet. So "E8 ML1 + Windows" legitimately resolves
  to nothing today.
- Automatable rule counts in the library (newest release per source), which
  set the order of follow-up generators:

  | Output | Platform | Rules |
  |---|---|---|
  | Remediation (detect + fix) | Windows 11 | 509 |
  | Compliance | Windows 11 | 483 |
  | Compliance | macOS | 265 (exists today) |
  | Config profiles | macOS | 173 (122 mobileconfig, 32 both, 19 DDM only) |
  | Remediation | macOS | 97 |

## Approaches considered

- **A. New Generate view with its own scope logic and a generator registry
  (chosen).** Wizard state in its own store; one pure resolver turns wizard
  choices into review groups; generators register which output/platform they
  handle and anything unregistered is Unsupported. Most new code up front,
  but the only option that takes the follow-up generators and mapping work
  without rework.
- **B. Restyle today's Review & generate and put a framework picker in front
  of it.** Less code, but the screen is built around "supporting checks for
  hand-selected manual controls" with a single include switch; linked
  framework switches, related rules and per-output rows would be bolted on to
  a structure the user wants replaced.
- **C. Framework mode ticks rules into the existing selection, then hands off
  to today's review.** Fastest, but overwrites hand-picked selections and
  cannot represent "linked framework off" or "related only". Ruled out.

The user picked A.

## Design

### Entry points and navigation

- A new **Generate** view in `VIEWS` (tab label "Generate"), full page, with
  its own URL like the other views.
- The existing `SelectionToolbar` "Generate" button navigates to the Generate
  view with source mode preset to **My selected rules** and the user's
  current outputs kept.
- Today's `GenerateReviewScreen` sub-screen (`isReviewingSelection`) is
  removed once the new view covers everything it did.

### Step 1 - What to create

Three large selectable cards, multi-select:

| Card | Plain description | Imports into (shown on card) |
|---|---|---|
| Compliance policies | Check whether devices meet each rule and mark them compliant or not. | Devices > Compliance (custom compliance) |
| Configuration profiles | Push the right settings so devices are configured correctly. | Devices > Configuration |
| Remediation scripts | Detect a problem and fix it automatically. | Devices > Scripts and remediations |

Each card shows a platform pill row (macOS, Windows). A pill is green when a
generator is registered for that output + platform, otherwise grey with
"Unsupported". A card with no registered generator on any platform is greyed
out, labelled Unsupported and cannot be selected. In this project only
Compliance policies is selectable, with macOS green.

Footer: "N selected - ..." and **Continue**. Continue is disabled with
nothing selected.

### Step 2 - What to cover

- Segmented switch: **Frameworks** | **My selected rules (N)**. The second
  shows the count from the existing selection store and is disabled with a
  hint when N is 0.
- **Platform** cards: macOS, Windows (Windows 11). A platform card is
  Unsupported (greyed, not selectable) when no selected output has a
  generator for it. Linux and Windows Server are not shown. Single platform
  per run (my call: generators and Intune policies are per-platform, and one
  platform keeps the counts and review list readable; multi-platform can come
  later).
- **Frameworks** (Frameworks mode only): search box plus benchmark cards
  grouped by publisher (ASD, NIST, platform benchmarks such as CIS / DISA
  STIG). A card is one benchmark name, filtered by the chosen platform (my
  call): with macOS chosen, "CIS Level 1" means the mscp rules tagged CIS
  Level 1; with Windows, the Windows 11 ones. A benchmark tagged on rules of
  several sources (e.g. "800-53 Moderate" on mscp rules and on NIST 800-53
  controls) seeds from all of them. Version-specific benchmark membership is
  treated as membership on any version, as `RuleRow.benchmarks` already does
  (my call; an OS-version choice can come later). Each card shows how many
  generatable rules it brings for the chosen platform and outputs, computed
  by the resolver from index data (see "Counts" below). A card that resolves to 0 is
  greyed out with "No <platform> rules mapped yet" and is not selectable, so
  nobody builds an empty run (my call). Multi-select.
- **Mapping** option:
  - (default) Supported rules only
  - Also follow related rules - adds looser `related` matches
- Live summary panel: total generatable rules, split into "directly from your
  frameworks", "from linked frameworks", "related" (when on) and "manual
  controls (not generated)", plus chips of the current choices.
- Footer: Back, and **Review N rules**.

In **My selected rules** mode the framework grid is replaced by a short
summary of the hand-picked selection; platform and mapping options still
apply (the platform filters which selected rules can be generated).

### Step 3 - Set values (conditional)

Shown in the progress bar only when the resolved, generatable rules include
any rule with organisation values (ODVs); otherwise the wizard is three
steps and Review is step 3. The progress bar entry carries a badge with the
number still needed ("3 needed").

- Two large radio choices at the top, each with its count:
  - **Only rules that need a value** - no default and no saved value, so a
    value is required for the rule to be generated.
  - **All rules with values** - also lists rules using a default or a saved
    value, to review or change.
  The step opens on "Only rules that need a value" when any exist, otherwise
  on "All rules with values" (user requirement: the user is asked which view
  they want).
- Search box, and a **Fill all with: <benchmark> values** button for each
  chosen benchmark that has per-benchmark values, applying that benchmark's
  value to every listed rule that has one.
- One card per rule: title, rule id and what it supports (e.g. "supports
  ISM-0421 (Essential Eight ML1)" or "linked via NIST 800-53 AC-11"), a status
  badge (Needs a value / Default / Set by you), and one field per ODV:
  - label and plain description from the ODV `description`, unit suffix where
    known;
  - input by `datatype`: number input with live range check from
    `validation.min/max`; dropdown for `enum` (`validation.enumValues`); free
    text for `string`/`regex` (validated against `validation.regex` when
    present);
  - **Suggested by your frameworks**: chips built from the ODV's
    `by_benchmark` values (and `recommended`), labelled with the benchmark
    display name; the chip matching a chosen framework is highlighted;
    clicking a chip fills the field;
  - when nothing is suggested, a **Leave this rule out of the download**
    option (sets a per-rule exclude override).
  - In "All rules with values", rules already satisfied are shown collapsed
    with their current value chip and a **Change** link.
- Side panel: a meter and counts for "Using a default", "Set by you",
  "Still needed", and a note that the user can continue.
- Footer: Back, "N still need a value", **Continue to review**.
- The user may continue with values still missing (my call, user approved
  in the mockup). Rules still missing a value appear in review flagged
  "Needs a value", with a link back to this step, and are left out of the
  download until filled. A missing value therefore never blocks the whole
  download, unlike today; an invalid value typed in a field is never saved.

Mockup: `docs/superpowers/specs/2026-12-08-generate-wizard-mockups/values-step.html`.

### Step 4 - Review & download (builder)

- Summary strip: "Creating [outputs] for [platform] covering [frameworks]"
  with a **Change** link back to step 1/2.
- Main column, in order:
  1. **Your frameworks** - one panel per chosen framework (or one "Your
     selected rules" panel): generatable rules with a checkbox each, an
     explanation line (which control it supports, e.g. "ISM-1418"), and small
     per-output markers (C = compliance, R = remediation, P = profile) showing
     which outputs this rule will appear in. Long lists collapse with
     "Show all N".
  2. **Also covered by linked frameworks** - one panel per linked framework,
     each with an on/off switch for the whole framework, a count badge
     ("+12 rules"), the controls it links through, and an expandable rule list
     with per-rule checkboxes. A rule a user unticks stays listed, struck
     through, "removed by you". When related is on, related-only rules sit in
     their own sub-group inside each panel with a **Related** tag.
  3. **Not generated** - collapsed panels for manual controls (go to the
     attestation checklist) and rules that cannot be generated for the
     chosen outputs/platform (with the reason).
- Sticky side panel: total rules, a stacked bar (your frameworks / linked /
  removed), per-output counts with a one-line description of the files,
  the checks status line, **Download (.zip)**, and notes such as "8 rules
  have no automatic fix, so they're only in the compliance policy".
- The release checks, custom-change checks and blocked rules from today's
  `GenerateChecksPanel` collapse into one line: "No problems found", or an
  expandable list when something needs attention. Download is disabled while
  anything is blocking, as today.

The approved mockups are in
`docs/superpowers/specs/2026-12-08-generate-wizard-mockups/flow-v2.html` (copied
from the brainstorming session; open in a browser).

### Rule resolution (pure logic)

A new pure module (e.g. `logic/generateScope.ts`) with Vitest coverage:

Input: wizard choices (outputs, platform, mode, chosen benchmarks or the
selection, follow-related flag, linked-framework switches, per-rule
overrides), rows, mappings index, generator registry.

1. **Seed rules.** Frameworks mode: every row whose `benchmarks` include a
   chosen benchmark. Selected-rules mode: the enabled selection.
2. **Direct rules.** Seed rules that are automated and generatable for the
   platform + at least one chosen output go to "your frameworks".
3. **Anchors.** Seed rules that are manual become anchors. For each anchor,
   walk supporter paths (`supported-by` steps, and with follow-related on,
   paths with at most one `related` hop, per `canExtendPath`) to automated
   rules generatable for the platform and outputs.
   - Path length 1 (the supporter maps straight to the anchor): "your
     frameworks", attributed to the anchor's framework.
   - Longer paths: "linked framework", grouped by the source framework of the
     intermediate rule adjacent to the anchor (my call: that is the framework
     whose control actually links the user's choice to the rule; e.g. an mscp
     rule reaching an 800-171 control through an 800-53 control is grouped
     under NIST 800-53).
   - Any path containing a `related` hop: marked related.
   - A rule reached several ways keeps its strongest placement: direct over
     linked, supports over related, then shortest path.
4. **Manual** anchors go to "not generated - manual" and feed the existing
   manual-attestation report, including which automated rules support them
   (as `automatedSupportByControl` does today).
5. Apply linked-framework switches and per-rule overrides last, so turning a
   framework back on restores previous per-rule choices.

The resolver output drives step 2 counts, step 3 groups and the generator
input. It reuses `supportChain` / `indirectMappings` rather than walking the
mapping graph again.

### Counts: index first, full rule in step 3

Step 2 must update instantly, so the resolver and each generator's "can I
generate this" predicate work on `RuleRow` index data (`assessment`,
`checkTypes`, `targetKeys`, `hasOdv`). The final verdict needs each rule's
full JSON (`planRuleCheck` in `logic/checkPlan.ts` can still find no check
for an OS version, no expected result, or conflicting checks). My call:

- Step 2 counts come from the index and are worded as "about N rules".
- Step 3 fetches the full rules (as today's review does) and is
  authoritative. Rules the full check rejects move into "Not generated -
  cannot be generated" with the reason, and the side panel counts update.
- No build-pipeline change (no precomputed flag) in this project. If the gap
  between step 2 and step 3 turns out large in practice, a precomputed
  "generatable" flag in the index is the follow-up.

So each generator declares two predicates: a fast index-level one and the
full-rule one used in step 3.

### Generator registry

- A registry of generators, each declaring `output` (compliance /
  configuration / remediation), `platform` (macOS / Windows), a predicate for
  "can this rule be generated by me" (e.g. has a bash check for macOS
  compliance), and a build function that returns files for the zip.
- Unsupported state everywhere in the UI (step 1 cards and pills, step 2
  platform cards, framework counts, step 3 "cannot be generated" reasons)
  is derived from this registry, never hard-coded.
- This project registers one generator: macOS compliance, wrapping today's
  `classifyReview` / chunking / `buildBundleFiles` path unchanged.
- One zip per download containing every selected output's files, with the
  existing manual-attestation and supporting-checks reports.

### State

- A new persisted wizard store (zustand `persist`, like `selectionStore`):
  outputs, platform, mode, chosen benchmarks, follow-related flag,
  linked-framework switches, per-rule overrides, and the current step.
  Overrides are pruned when they no longer apply, as
  `supportingChecksStore.prune` does today.
- The wizard never adds or removes rules in the existing selection store.
- **Organisation values (ODVs)** - user decision: edited in the conditional
  Set values step (step 3), with a value chip and "Change" link on each
  affected row in review. Values are saved exactly as the Rules tab and today's
  supporting-check rows save them (`useSelectionStore.setOdvValue`, which
  stores a disabled entry for rules not hand-picked), so they appear in
  Export/Import and carry across both modes and the Rules tab.
- **Defaults** - user decision: in both modes, direct supporters and every
  linked framework are on by default; the user switches off what they don't
  want. In "My selected rules" mode this means the same hand-picked selection
  produces a larger zip than today's screen; that is intended.
- `supportingChecksStore` stays, narrowed to the coverage views that also use
  it (`FrameworkCoverageTab`, `frameworkPairs`, `PairCoverageReport`'s "Add
  supporting checks"), so their numbers and toggle behave as today (my call:
  coverage is a separate question from what goes in a download, and changing
  it is out of scope). The Generate flow stops reading it. Export/Import is
  unchanged: old and new settings files keep their `supportingChecks` block,
  and wizard state is not exported (my call).

### Responsive behaviour

Full page at desktop width: step 2 frameworks + summary, step 3 main column +
sticky side panel. At narrow widths (~375px) side panels stack below the main
content and the download button stays reachable (sticky footer). Verify with
Playwright screenshots at ~375px and desktop width, per `CLAUDE.md`.

### Testing

- Vitest for the resolver (seeds, anchors, linked grouping, related on/off,
  strongest placement, switches and overrides, Unsupported derivation from
  the registry) and the wizard store.
- Playwright e2e for the full flow: E8 ML1 + macOS framework run reaches a
  downloadable zip; linked framework off reduces the count; related toggle
  adds tagged rules; Unsupported cards cannot be selected; "My selected rules"
  entry from the toolbar. Update or replace `generate-checks.spec.ts` and
  `supporting-checks.spec.ts`.
- Screenshots at narrow and desktop widths for each step.

## Follow-up projects (in order, each its own design)

1. Windows remediation (Intune Remediations detect + fix pair) - 509 rules.
2. Windows compliance (PowerShell discovery + rules JSON) - 483 rules.
3. macOS configuration profiles (mobileconfig; DDM handling decided then) -
   173 rules.
4. macOS remediation - 97 rules.

Linux and Windows Server stay Unsupported until the user decides otherwise.

## Left to the builder

- Exact component breakdown and file names.
- How the "Imports into" text and platform pills are worded per output,
  checked against Microsoft's Intune documentation (which platforms each
  Intune feature supports) before shipping.
- How long lists paginate or virtualise in step 3 (hundreds of rules once
  Windows generators land).
- URL representation of wizard state (whether a run can be shared by link) -
  default to the persisted store only, unless trivial.
