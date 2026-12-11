# Choosing several platforms in one Generate run - design

Date: 2026-12-11
Status: approved 2026-12-11
Builds on: `2026-12-10-windows-generators-design.md` (shipped).

## Intent

Today the Generate wizard builds for one platform per run. The user's
typical customer says "I need to be compliant with framework X on both
macOS and Windows". The wizard's job is to make that simple: one run, one
combined list of rules and resources that gets them there, and one
download.

## Goals

1. **Platforms are multi-select on step 1, joined by OR.** (They move from
   step 2 to step 1, beside the outputs, so a mismatch warning sits next to
   both choices; user decision 2026-12-11.) Picking macOS and
   Windows includes every rule that is on macOS **or** on Windows (or
   both). A rule never has to be on all the chosen platforms.
2. **Outputs follow the chosen platforms.** An output can be ticked when at
   least one chosen platform supports it, and it is built only for those
   platforms. The existing per-output pills already show which platforms
   support which output (e.g. Remediation scripts: Windows, macOS:
   Unsupported), so the step needs no new pills.
3. **Step 2 lists the frameworks of every chosen platform once.** The list
   is the union of each platform's own frameworks plus the control
   frameworks, without duplicates. Choosing ISM selects its rules on every
   chosen platform. Rule counts on cards count the union.
4. **One combined review list (user choice A).** The review step shows a
   single list of rules across all chosen platforms:
   - each rule shows a small platform pill when more than one platform is
     chosen,
   - a Platform filter (All plus one entry per chosen platform) joins the
     existing filters, shown only when more than one platform is chosen,
   - the warning, notes and "not in the download" counts and filters cover
     every platform,
   - the side panel has an expandable **resource breakdown** grouped by
     platform (user request), e.g.

     ```
     Windows
       10 remediation packages
       6 compliance policies
     macOS
       8 compliance policies
     ```

     A chosen platform that builds nothing for the chosen outputs is listed
     with "Nothing to build for the chosen outputs". The remediation package
     count's 200-package warning stays as it is,
   - the rule window shows which platform the rule is generated for.
   - **Every rule is listed once** (user requirement), never once per
     platform.
   - **Include or leave out per platform** (user requirement). A rule on one
     chosen platform keeps today's single checkbox. A rule on several chosen
     platforms shows one checkbox per platform in its row (e.g. "macOS",
     "Windows"), so it can be left out on macOS because of a macOS warning
     and kept on Windows. Its notes say which platform each applies to
     (e.g. "macOS: ..."). The "Include for all macOS versions" and "Include
     anyway" choices are per platform in the same way.
5. **One download.** With one platform chosen the zip is unchanged. With
   several, each platform's files go in a folder named after its label
   (`macOS/`, `Windows/`), laid out inside exactly as today. The shared
   reports (manual attestation, supporting checks) appear once at the zip
   root and cover all platforms.
6. **Still no source names or OS names in code** (standing rule). The macOS
   compliance guide shown on review is keyed on the group's
   `intune_platform`, not on the id `macos` as it is today.

## Non-goals

- New generators or output types.
- Per-platform organisation values: values belong to rules, and rules
  already belong to a platform, so the Set values step is unchanged.
- Changing what a single-platform run produces.

## Anti-goals

- AND semantics: a rule left out because it is not on every chosen
  platform.
- A review that makes the user switch between platforms to see whether the
  run is complete.

## Approaches

**Review layout**
- **A. One list with platform pills and a Platform filter** - chosen by the
  user: the wizard exists to simplify, and the customer thinks in terms of
  one framework across their fleet.
- B. A tab per platform - rejected: splits the answer to "am I covered?"
  into several screens.

**How the logic handles several platforms**
- **Scope over the platform set in one pass, download plans per platform** -
  my call (revised while planning, 2026-12-11). Resolving scope once over all
  chosen platforms gives each rule one entry that records, per platform, its
  outputs and whether it is included there, which is what "listed once" with
  per-platform checkboxes needs. Download plans, packing and generators stay
  per platform, so every per-platform rule (versions, languages, packing,
  HKCU handling) works exactly as tested today.
- Resolving the whole scope per platform and merging - rejected: merging
  placements, counts and linked groups afterwards is harder than resolving
  once.

## Decisions (my calls, flagged)

- **Stored state.** `platform: string | null` becomes `platforms: string[]`
  (in the order of `_platforms.json`). Persisted state version 3 migrates
  `platform: 'macos'` to `platforms: ['macos']` and `null` to `[]`.
- **Blocking is per output, never per platform** (user decision). An
  output that no chosen platform supports blocks, as today: macOS alone
  with Remediation scripts cannot continue. An output that at least one
  chosen platform supports never blocks: each platform builds the chosen
  outputs it supports, a platform that supports none of them builds
  nothing, and the resource breakdown says so (e.g. macOS and Windows with
  only Remediation scripts: Windows builds packages, macOS shows "Nothing
  to build for the chosen outputs").
- **Rule choices are stored per rule and platform.** `ruleOverrides`,
  `includeAllVersionsRuleIds` and `includeUserSettingRuleIds` key on
  rule id plus platform id. Persisted entries from before (rule id only)
  migrate to the platform the rule was on in that run's stored platform.
- **A rule on more than one chosen platform** (its targets match two
  groups; none do today) appears once in the list with both pills and a
  checkbox per platform, and is generated in each platform's output where
  it is included.
- **Manual controls** (e.g. ISM controls without a target) are anchors for
  every chosen platform; their supporting checks from all platforms are
  merged, and each control appears once in the attestation report.
- **Linked framework groups** with the same key on several platforms merge
  into one group with one on/off switch.
- **Folder names** use the group label made file-safe, the same rule as
  generated file names.

## Left to the builder

- Module layout of the merge step, and how the per-platform plans are held
  in the review step.
- Exact wording of the per-platform side panel lines.

## Testing

- Vitest: OR semantics (a rule on only one chosen platform is included);
  the union of frameworks on step 2 without duplicates; outputs enabled by
  any chosen platform; a platform with nothing to build shown in the breakdown; per-platform include choices; scope merge (shared
  anchors, merged linked groups, a rule matching two groups); download
  folders for several platforms and unchanged layout for one; state
  migration from `platform` to `platforms`.
- Playwright: tick macOS and Windows, choose ISM, see one combined review
  list with platform pills, the Platform filter and the resource breakdown, download contains
  `macOS/` and `Windows/`. Screenshots at ~375px and ~1280px.
