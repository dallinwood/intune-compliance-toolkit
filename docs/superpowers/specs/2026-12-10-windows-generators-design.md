# Windows generators and configurable platform groups - design

Date: 2026-12-10
Status: approved 2026-12-10
Builds on: `2026-12-08-generate-wizard-design.md` and
`2026-12-09-generate-wizard-round-2-design.md` (both shipped).

## Intent

The Generate wizard can only build macOS compliance policies today. The user
wants Windows generators next: Windows custom compliance policies and Windows
Remediations. Today only the CIS Windows 11 source (ansible-lockdown) has
automated Windows rules, but more checks, sources and mappings will be added,
and the generators must pick them up without code changes.

The user's standing rule, which applies to macOS as well as Windows: **nothing
in code may say "only take rules from framework X".** Which rules a platform
covers, and which outputs a platform supports, must come from the data and
from hand-edited config, the same way the vocabulary and mappings work.

## Goals

1. **Platform groups in config.** A new hand-edited file
   `baselines/_platforms.json` (with `_platforms.schema.json`, checked by
   `tools/validate_library.py`) defines the wizard's platforms. Each group has:
   - `id`, `label` (shown in the wizard, e.g. "Windows").
   - `terms`: what applicability targets belong to the group. A term is
     either a version key exactly as rules write it (`"Windows 11"`, i.e.
     target + space + version, see `logic/applicability.ts`) or a bare target
     name (`"macOS"`) matching every version of that target. Windows uses
     version keys so that `Windows Server-2022` etc. stay out.
   - `intune_platform`: `"macos"` or `"windows"`. This picks the Intune file
     format, which Intune itself fixes per OS; it is the only place code knows
     about an OS.
   - `outputs`: for each supported output (`compliance`, `remediation`), the
     script languages accepted, e.g. `{ "compliance": ["powershell"],
     "remediation": ["powershell"] }`. An output absent from the map is
     Unsupported for that group.
   - `system_context_markers`: case-insensitive substrings that mean a script
     touches the signed-in user's settings (for Windows: `HKCU:`,
     `HKEY_CURRENT_USER`). See goal 6.
   Initial content: macOS (`terms: ["macOS"]`, compliance in bash/zsh) and
   Windows (`terms: ["Windows 11", "Windows 10"]`, compliance and remediation
   in powershell). Linux and Windows Server are not listed (excluded, as
   before).
2. **No source names in code.** `platforms.ts`'s hard-coded `sourceNames`
   (`mscp`, `lockdown_cis_windows11`) and `checkPlan.ts`'s
   `GENERATED_TARGET = 'macOS'` / `GENERATED_LANGUAGES` are replaced by the
   group config. A row is on a platform when any of its scope keys / target
   keys matches a group term. A platform's "own" frameworks on step 2 are the
   sources that have at least one rule on the platform. A new source with
   Windows 11 rules appears with no code change; a source that names Windows
   differently needs only a new term in `_platforms.json`.
3. **What a rule can become depends only on what it carries** (no source data
   edits, no overlays):
   - **Compliance:** the rule is automated and has a check item, under one of
     the group's targets, in one of the group's compliance languages.
   - **Remediation:** the same, plus a remediation step in one of the group's
     remediation languages.
   - Today all 483 automated CIS Windows 11 rules qualify for both.
4. **Remediation is Windows-only by config, not by code.** The Remediations
   generator supports every group whose `outputs` lists `remediation`; today
   that is only Windows. macOS shows Remediation scripts as Unsupported.
5. **Configuration profiles stay Unsupported on every platform.** The user
   will build a separate, more capable profile editor later.
6. **Everything runs as SYSTEM** (user decision). Generated scripts and import
   instructions always use the System context, never "logged-on user". A rule
   whose check or fix script contains one of its group's
   `system_context_markers` gets a review warning: "Runs as SYSTEM, so it
   can't check or change the signed-in user's setting." It is **left out of
   the download by default**, with an "Include anyway" choice on review,
   following the existing "Include for all macOS versions" pattern. 13 CIS
   Windows 11 rules hit this today.
7. **Windows compliance output.** Per chunk: a PowerShell discovery script
   and a rules JSON, packed under the existing `limitsConfig.ts` limits (100
   rules, 100 KB rules JSON, 1 MB script, with headroom). The CIS checks
   report pass/fail by exit code (`result` is null), so each rule becomes a
   boolean setting (`SettingName` = rule setting name, `Operator` IsEquals,
   `DataType` Boolean, `Operand` true). The script prints one line,
   `ConvertTo-Json -Compress`, as Intune requires. A check item that does
   carry an expected `result` keeps the macOS-style value comparison.
8. **Windows Remediations output, packaging chosen by the user** (user
   decision C). On the Outputs step, when Remediation scripts is ticked, a
   choice appears:
   - **One package per CIS section** (default): one detection + remediation
     pair per source, release and top-level section. Detection runs each
     rule's check, prints the failing rules (trimmed to Intune's 2,048
     character output limit with a "+N more" tail) and exits 1 if any failed.
     Remediation runs the fix only for rules whose check fails.
   - **One package per rule:** one pair per rule, using the rule's own check
     and fix.
   - A warning sits under the choice: Intune allows 200 remediation script
     packages per tenant, counting packages already in the tenant. Once a
     scope is chosen it shows the real number ("This creates 483 packages").
     On review the warning becomes amber when the count passes 200; it never
     blocks the download.
9. **All scripts run in 64-bit PowerShell.** Custom compliance runs 32-bit by
   default, which reads the redirected registry; generated scripts relaunch
   themselves in the 64-bit host when started in 32-bit. Files are written as
   UTF-8 without BOM (Microsoft's requirement when signature checks are on).
10. **Import instructions in the zip.** A short `README.md` per output folder
    lists each policy or package with its name, description, and the exact
    Intune settings to use (System context, 64-bit Yes, signature check No).
11. **Organisation values** (`$ODV_name` placeholders) flow through the
    existing Set values step into both compliance and remediation scripts.

## Non-goals

- Configuration profiles (any platform).
- Windows Server, Linux generators.
- macOS remediation (Intune Remediations is Windows-only).
- Editing, rewriting or overlaying source data (e.g. rewriting HKCU scripts
  to loop over user profiles).
- A Microsoft Graph import script.
- New Windows mappings to ISM / E8 / NIST (arrive later through the existing
  mapping files; the wizard already follows them).

## Anti-goals

- Any code path that names a source (`mscp`, `lockdown_cis_windows11`, ...)
  to decide what a platform or output covers.
- A detection that reports "compliant" for a setting it did not actually
  read (the HKCU-as-SYSTEM case must never be silent).

## Constraints (verified against Microsoft Learn, 2026-12-10)

- Remediations: "You can have up to 200 script packages." Detection output
  max 2,048 characters. Detection exit 1 means issue found; any other exit
  code skips remediation. UTF-8, no BOM when signature check is on. No reboot
  commands. (learn.microsoft.com/intune/device-management/tools/deploy-remediations)
- Custom compliance (Windows): one discovery script per policy, 1 MB max,
  10 minutes max runtime, runs as System and 32-bit by default, output must
  be single-line compressed JSON. Rules JSON up to 100 KB and 100 rules.
  (learn.microsoft.com/intune/device-security/compliance/create-custom-script,
  .../create-custom-json)
- The CIS scripts call `exit`, so combined scripts must run each rule's
  script in a way that returns to the caller (e.g. writing it to a temp
  `.ps1` and invoking it with `&`, which sets `$LASTEXITCODE`), not inline.
  The exact mechanism is the builder's call; it must keep a section of ~100
  checks well under 10 minutes.

## Approaches

**Where platform groups live**
- **A. New `baselines/_platforms.json`** - chosen by the user. One readable
  place for "what a target is called" and "what it can generate", with its
  own schema and validation.
- B. The empty `targets` vocabulary in `_vocabulary.json` - rejected: entries
  only carry a label, terms and a flat tag list, so outputs and languages
  would be squeezed into tags.

**Remediation packaging**
- A. Per rule only - exceeds Intune's 200-package limit for CIS Windows 11.
- B. Per section only - fits, but loses per-rule granularity.
- **C. User picks, with the limit warning** - chosen by the user.

**Run context:** System for everything (user decision), with the HKCU
warning and default exclusion instead of per-user packages.

## Decisions (my calls, flagged)

- **Large sections are split into parts.** Per-section remediation packages
  use the same grouping and caps as compliance chunks (source, release,
  top-level section via `sectionOf`, i.e. `section_path[0]`; at most the
  `maxRulesPerChunk` rules per package, then `-partN`). CIS Windows 11
  section 18 has 317 rules, so it becomes about four packages. This keeps
  runtime and detection output manageable; Microsoft documents no script
  size or runtime limit for Remediations. The "This creates N packages"
  count uses the same packing.
- **Splits respect the lowest subsection, and parts name their range**
  (user requirement, 2026-12-10, applies to every chunked output on every
  platform, including macOS compliance). When a section is split, a part
  ends early rather than cutting the lowest-level subsection a rule sits in
  (its full `section_path`) in two, so the whole subsection starts the next
  part. A subsection is split only when it alone exceeds the cap. Every
  split part is explicit about the range it holds: the file/package name and
  the policy or package description and README line state the first and last
  rule id (e.g. `...-section18-part2-18.4.1-to-18.9.12`, "Section 18, part 2
  of 4: rules 18.4.1 to 18.9.12").
- **Packages hold only the rules that survive review** (unticked, HKCU
  default-excluded, missing values, no fix script). A section with no
  surviving rules produces no package. Rules without a fix script still go to
  compliance if chosen.
- **First matching item wins**, as on macOS: the first check item and first
  remediation step in a group language. (No CIS Windows 11 rule has more than
  one PowerShell check or fix today.)
- **Values are scoped per rule.** Each rule's script runs in its own scope
  with its own `$ODV_` assignments prepended, so two rules can use the same
  value name with different values.
- **"Include anyway" is never silent in the output either:** the included
  HKCU rule's compliance description and its remediation package README line
  say "Evaluated as SYSTEM: reads and changes the SYSTEM account's own user
  settings, not the signed-in user's."
- **No version choice for Windows.** Version handling stays generic per
  group (versions come from the group's matched targets); with only Windows
  11 rules there is nothing to choose, and nothing in the wizard asks.
- **Compliance chunking for Windows** uses the existing `packChunks`
  grouping (source, release, section) and limits; policy names follow the
  existing `<platform>-<source>-<release>-<section>[-partN]` pattern with the
  group id in place of `GENERATED_TARGET`.

## Left to the builder

- Internal module layout (e.g. a shared PowerShell script writer under
  `logic/scriptGen/`), naming of generated files and folders, the exact
  wording of warnings beyond the quoted lines.
- How the existing macOS-specific version planning (`checkPlan.ts`) is
  generalised per group; Windows rules today carry no `by_version` branches.
- Migration of persisted wizard state from `platform: 'windows'` /
  `'macos'` ids (keep the ids `macos` and `windows` in config so no
  migration is needed).

## Testing

- Vitest: `_platforms.json` parsing and term matching (version key vs bare
  target, Server excluded); a new source with matching rules is picked up
  without code change; eligibility for compliance/remediation from check and
  fix languages; HKCU marker detection and default exclusion; Windows rules
  JSON entries; per-section vs per-rule packaging and package counts; output
  trimming to 2,048 characters; generated script text (64-bit relaunch, one
  JSON line).
- Python: schema and validator tests for `_platforms.json`.
- Playwright: Windows selectable for compliance and remediation; macOS
  remediation and all configuration profiles Unsupported; packaging choice
  and 200-package warning; HKCU warning with Include anyway. Screenshots at
  ~375px and ~1280px.
- Local smoke test (not CI): run a generated Windows **discovery/detection**
  script on this Windows machine and confirm it prints valid one-line JSON /
  exits as expected. Never run remediation scripts locally.
