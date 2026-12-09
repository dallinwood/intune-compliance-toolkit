# Generate wizard round 2 - design

Date: 2026-12-09
Status: approved 2026-12-09
Builds on: `2026-12-08-generate-wizard-design.md` (shipped). Mockup:
`2026-12-08-generate-wizard-mockups/round-2.html`.

## Intent

The first version works, but the user found parts of it confusing: a Generate
button in the header next to a Generate tab, benchmarks presented as
"frameworks" when the Frameworks tab means something else, manual-control
counts on a step that only generates automated rules, a right-hand panel that
is hard to read, the mapping option buried below a long grid, and review notes
hidden behind an expandable list. The goal is "readable and clear", keeping the
visual design and layout the user likes.

## Goals

1. **Header:** remove the Generate button from the header (the Generate tab
   replaces it). Keep "N selected · Clear selection".
2. **Settings panel:** a gear "Settings" button next to Search opens a panel
   holding, in order:
   - **Rule lists** - rows per page: 25 / 50 / 100 / 200 / Infinite scroll.
   - **Appearance** - Light / Dark / Match system.
   - **Your settings file** - Export and Import (moved out of the header,
     behaviour unchanged).
   Built so more options can be added as sections later.
3. **Step 2 - Frameworks, then Benchmarks:**
   - **Frameworks** are the manifest sources shown on the Frameworks tab
     (display names, e.g. "ASD Information Security Manual"), offered for the
     chosen platform: the platform's own source(s) plus the control-framework
     sources (ASD ISM, ASD E4EIT, NIST SP 800-53, NIST SP 800-171). Each card
     shows how many automated rules it brings for the platform ("about N macOS
     rules", "through mappings" when they come via mappings) and a tag
     (Platform baseline / N benchmarks / No benchmarks).
   - **Frameworks that can generate nothing are hidden** (user decision), so
     only frameworks that bring at least one generatable rule are selectable.
     The count uses the current mapping setting, so E4EIT appears only with
     Related on. A framework already chosen that drops to 0 stays visible in its
     0 state so it can be unticked (keeps the earlier stuck-card fix).
   - **Benchmarks** section appears only when at least one framework is chosen,
     grouped under each chosen framework, showing only that framework's
     benchmarks, each with an "about N" count. Benchmarks with 0 are hidden
     the same way (chosen ones stay visible).
   - **Selection semantics** (user approved): a chosen framework with no
     benchmark chosen covers all of that framework; choosing benchmarks narrows
     that framework to them. Only the chosen frameworks' own rules seed the run
     (a NIST 800-53 Moderate choice no longer seeds mSCP rules merely tagged
     800-53 Moderate; they arrive through the 800-53 mappings, or directly if
     the mSCP framework is also chosen).
   - **Mapping** becomes a compact box at the top right, next to the title and
     the Frameworks / My selected rules switch: a two-way switch "Supported
     only" / "+ Related" with one line of help.
4. **No manual counts anywhere; manual controls only as "automatable"** (user
   decision):
   - Manual controls still act as anchors for mappings (that is how ISM / E8
     find macOS rules), but are never counted or listed as "manual".
   - A manual control with at least one linked automated rule that will be
     generated is shown as **automatable**: in the step 2 right panel as a line
     "Covers N controls through automated rules" (no separate manual figure),
     and on review in an "Automatable controls" panel (replacing "Not generated
     - manual controls"), each control with the automated rules that cover it.
   - A manual control with **no** linked automated rule is not listed or
     counted anywhere in the wizard, **and is left out of the download** (user
     decision): `manual-attestation.md` lists only automatable controls with
     their covering rules, and is omitted from the zip when there are none.
   - Consequence: a run whose scope holds only manual controls with no
     automated support produces nothing; step 2's continue button is disabled
     with the usual "no rules" state, and the round-1 "Review manual controls"
     path for manual-only runs is removed.
   - The "cannot be generated" list on review (automated rules a generator
     rejects) stays, since those are automated rules.
5. **Right panel restructure (step 2):** one big number "N automated <platform>
   rules", then "By framework" rows (framework, or framework · benchmarks, with
   counts) and an overlap row ("In both" as a negative) so they add up to the
   total, then "How they were found" (map straight to a chosen control /
   through a linked framework / of which related, when Related is on) adding up
   to the total, then the existing note about unticking on review.
6. **Review notes on rule rows:** each rule row shows a small icon next to its
   output markers (C), in the same style - a notepad for a note (info), an
   amber triangle for a warning (e.g. needs a value). Hover, click or keyboard
   focus + Enter opens a popover with the message and any action link (e.g.
   "Set values", "See what changed"). A legend sits under each panel. The side
   panel's long expandable checks list is replaced by a one-line summary with
   counts ("No problems that block the download", "1 rule needs a value · 75
   rules have notes") and a "Show only rules with notes" filter. Checks that are
   not about one rule (e.g. history could not be loaded for a framework) stay as
   single lines in the side panel.

7. **Clickable progress steps** (user request): every completed step in the
   progress bar (and the compact "Step N of M" form at narrow widths, via the
   step label) is a button that jumps straight back to that step. Steps ahead
   of the current one are clickable only when every step before them is
   complete (outputs chosen; coverage resolving to at least one rule; the
   values step is never a gate since it never blocks), otherwise shown as
   plain, non-interactive text with `aria-disabled`. The current step is marked
   `aria-current="step"`. Choices are kept when jumping, as they already are
   with Back.

## Non-goals

- New generators, Linux, Windows Server (unchanged).
- Changing the download contents or zip layout.
- Changing the coverage views.

## Decisions (my calls, flagged)

- **Rows per page moves fully into Settings:** persisted in localStorage, the
  single source of truth; the page-size selector under the rules table is
  removed and `size` leaves the URL (old links with `size=` are ignored). Page
  navigation stays under the table.
- **Appearance replaces the footer "Dark mode" link** (user said the mockup
  "looks great", which included it).
- **Wizard state migration:** persisted `benchmarks` choices from round 1 are
  migrated by mapping each benchmark to the framework(s) that carry it and
  keeping it as a benchmark under that framework; anything that no longer maps
  is dropped (persist version bump).
- **Popover** uses the existing shadcn/base-ui Popover or Tooltip primitive;
  icons from lucide-react (`NotebookPen` or `StickyNote`, `TriangleAlert`).

## Testing

- Vitest: framework catalog (frameworks per platform, hidden when 0, chosen
  stays), scope with framework + benchmark semantics (whole framework, narrowed
  framework, seeds limited to chosen frameworks), right-panel breakdown adds up,
  settings store, wizard state migration, per-rule notes mapping from checks.
- Playwright: header has no Generate button; Settings panel export/import and
  rows-per-page (persisted across reload); step 2 frameworks then benchmarks,
  hidden zero frameworks, E4EIT appears with Related on; review row note icon
  opens a popover; "Show only rules with notes" filters. Screenshots at ~375px
  and ~1280px per CLAUDE.md.
