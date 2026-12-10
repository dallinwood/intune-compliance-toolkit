import type { Architecture, CheckItem, CheckResult, Rule, RuleCheck } from '../types/library'
import { versionsForTarget } from './applicability'
import type { IntuneDataType } from './operatorMap'
import type { GenerateOutput } from './generate/platforms'
import { groupMatchesVersionKey, groupOfApplicability, groupTargets, outputLanguagesOf, type PlatformGroup } from './platformGroups'
import {
  canonicalOdvValue,
  effectiveOdvValue,
  odvPlaceholder,
  odvPlaceholderNames,
  odvSubstitutionMode,
  substituteOdvs,
  validateOdvValue,
} from './odv'
import type { OdvValues } from './selectionEntry'

export interface ExpectedResult {
  type: CheckResult['type']
  value: number | string
}

export interface CheckBranch {
  majors: string[]
  shell: string
  expected: ExpectedResult
}

export interface NewerBranch {
  shell: string
  expected: ExpectedResult
}

export interface RuleCheckPlan {
  kind: 'shell'
  id: string
  title: string
  settingName: string
  architecture: Architecture
  reporting: 'raw' | 'boolean'
  dataType: IntuneDataType
  operand: number | string | boolean
  branches: CheckBranch[]
  newerThan: string
  newerBranch: NewerBranch | null
  // The canonical effective value of every ODV, for display (titles, descriptions).
  odvValues: OdvValues
  // Only the variable-mode ODVs: the script exports each as ODV_<name> before
  // running the check, whose shell then still contains $ODV_<name> on purpose.
  exportedOdvs: Record<string, string>
  // True when mSCP lists no macOS version and the user chose to run the default check on every version.
  assumesAllVersions: boolean
}

export interface PlanRuleCheckOptions {
  // Build a rule mSCP maps to no macOS version from its default check, run on every version.
  assumeAllVersions?: boolean
  // The platform being generated for; without one, the first group the rule is on.
  platform?: PlatformGroup
  // The output being generated; without one, any language the platform scripts in is accepted.
  output?: GenerateOutput
}

export const NO_MACOS_VERSION_PROBLEM = 'mSCP does not map this rule to any macOS version.'

// Hard failure: with no default check there is nothing to run on every version, so including all versions cannot help.
export const NO_DEFAULT_CHECK_PROBLEM = 'mSCP gives this rule no default check to run on every macOS version.'

export function isNoVersionProblem(problem: string): boolean {
  return problem === NO_MACOS_VERSION_PROBLEM
}

// No macOS release has major version 0, so a newer branch above it runs on every version.
const OLDER_THAN_EVERY_MACOS_MAJOR = '0'

export interface GeneratedCheckChoice {
  target: string
  item: CheckItem
}

// The only check item a generator reads: the first, in list order, under one
// of the platform group's targets, whose language the group (or the given
// output on it) scripts in. Items for other targets, in other languages, and
// instructions (plain-English guidance, never a script) are shown in the
// details but never scripted. A caller that knows the platform being generated
// passes it; otherwise the first group the rule is on stands in.
export function generatedCheckChoice(
  rule: Pick<Rule, 'check' | 'applicability'>,
  group: PlatformGroup | null = groupOfApplicability(rule.applicability),
  output?: GenerateOutput,
): GeneratedCheckChoice | null {
  if (group === null) return null
  const languages = outputLanguagesOf(group, output)
  for (const target of groupTargets(group)) {
    const item = (rule.check?.[target] ?? []).find((candidate) => languages.has(candidate.language))
    if (item !== undefined) return { target, item }
  }
  return null
}

export function generatedCheckItem(
  rule: Pick<Rule, 'check' | 'applicability'>,
  group: PlatformGroup | null = groupOfApplicability(rule.applicability),
  output?: GenerateOutput,
): CheckItem | null {
  return generatedCheckChoice(rule, group, output)?.item ?? null
}

// The versions the rule lists on the platform group, e.g. its macOS versions.
function listedGroupVersions(
  rule: Pick<Rule, 'applicability'>,
  group: PlatformGroup | null = groupOfApplicability(rule.applicability),
): string[] {
  if (group === null) return []
  return groupTargets(group).flatMap((target) =>
    versionsForTarget(rule.applicability, target).filter((version) => groupMatchesVersionKey(group, target, version)),
  )
}

// Only a bare-target term (macOS) matches an entry without a version, so only
// such a rule (an mSCP rule no release lists) can be on a group with no version.
export function isOnPlatformWithoutVersion(rule: Pick<Rule, 'applicability'>): boolean {
  return groupOfApplicability(rule.applicability) !== null && listedGroupVersions(rule).length === 0
}

export type RuleCheckPlanResult = RuleCheckPlan | { problem: string }

const NON_SETTING_NAME_CHARACTER = /[^A-Za-z0-9_]/g
const INTEGER_TEXT = /^-?[0-9]+$/

export function settingNameFor(rule: Rule): string {
  return rule.source.upstream_rule_id.replace(NON_SETTING_NAME_CHARACTER, '_')
}

function majorOf(version: string): string {
  return version.split('.')[0]
}

function byMajorAscending(left: string, right: string): number {
  return Number(majorOf(left)) - Number(majorOf(right))
}

// mSCP's check script pipes osascript into base64, and osascript ends its
// output with a newline, so the device reports base64 of the value plus "\n".
// mSCP 1.x encoded exactly that (scripts/generate_guidance.py:1309 on the
// sequoia branch: f"{result['base64']}\n"). mSCP 2.0's own encoder
// (macsecurityrule.py:312) is unreachable for string values, so it is no guide.
function base64ExpectedValue(text: string): string {
  const bytes = new TextEncoder().encode(`${text}\n`)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function resolveExpected(result: CheckResult, odvValues: OdvValues): ExpectedResult | { problem: string } {
  const substituted = typeof result.value === 'string' ? substituteOdvs(result.value, odvValues) : result.value

  if (result.type === 'integer') {
    if (typeof substituted === 'number' && Number.isSafeInteger(substituted)) return { type: 'integer', value: substituted }
    if (typeof substituted === 'string' && INTEGER_TEXT.test(substituted) && Number.isSafeInteger(Number(substituted))) {
      return { type: 'integer', value: Number(substituted) }
    }
    return { problem: `mSCP expects an integer result, but the expected value is ${JSON.stringify(substituted)}.` }
  }
  if (result.type === 'base64') return { type: 'base64', value: base64ExpectedValue(String(substituted)) }
  return { type: 'string', value: String(substituted) }
}

function sameExpected(left: ExpectedResult, right: ExpectedResult): boolean {
  return left.type === right.type && left.value === right.value
}

function generatedCheckTexts(checkItem: CheckItem | null): string[] {
  const checks = [checkItem?.default, ...Object.values(checkItem?.by_version ?? {})]
  return checks.flatMap((check) => [check?.shell, check?.result?.value]).filter((text): text is string => typeof text === 'string')
}

interface ResolvedOdvs {
  values: OdvValues
  // The values the script exports instead of text-replacing.
  exported: Record<string, string>
  // The values text-replaced into each check shell.
  textValues: OdvValues
}

function resolveOdvs(rule: Rule, selected: OdvValues, checkItem: CheckItem | null, group: PlatformGroup | null): ResolvedOdvs | { problem: string } {
  const declaredNames = new Set(rule.odvs.map((odv) => odv.name))
  for (const name of generatedCheckTexts(checkItem).flatMap(odvPlaceholderNames)) {
    if (!declaredNames.has(name)) {
      return { problem: `This rule uses ${odvPlaceholder(name)} but defines no organization-defined value named ${name}.` }
    }
  }

  const resolved: ResolvedOdvs = { values: {}, exported: {}, textValues: {} }
  for (const odv of rule.odvs) {
    const mode = odvSubstitutionMode(rule, odv, group)
    const storedValue = Object.hasOwn(selected, odv.name) ? selected[odv.name] : null
    const effective = effectiveOdvValue(odv, storedValue)
    const label = rule.odvs.length > 1 ? ` "${odv.name}"` : ''
    if (effective === null) return { problem: `This rule needs an organization-defined value${label}.` }

    const canonical = canonicalOdvValue(odv, effective)
    const invalidReason = validateOdvValue(odv, canonical, mode, rule.id)
    if (invalidReason) return { problem: `The organization-defined value${label} is invalid: ${invalidReason}` }

    resolved.values[odv.name] = canonical
    if (mode === 'variable') resolved.exported[odv.name] = String(canonical)
    if (mode === 'text') resolved.textValues[odv.name] = canonical
  }
  return resolved
}

interface VersionCheck {
  major: string
  shell: string
  expected: ExpectedResult
}

function resolveCheck(shell: string, result: CheckResult, odvs: ResolvedOdvs): NewerBranch | { problem: string } {
  const expected = resolveExpected(result, odvs.values)
  if ('problem' in expected) return expected
  return { shell: substituteOdvs(shell, odvs.textValues), expected }
}

function resolveVersionCheck(checkItem: CheckItem | null, version: string, odvs: ResolvedOdvs): VersionCheck | { problem: string } {
  const check: RuleCheck | null = checkItem?.by_version[version] ?? checkItem?.default ?? null
  if (!check?.shell) return { problem: `mSCP has no check for macOS ${version}.` }
  if (!check.result) return { problem: `mSCP gives no expected result for macOS ${version}.` }

  const resolved = resolveCheck(check.shell, check.result, odvs)
  if ('problem' in resolved) return resolved
  return { major: majorOf(version), ...resolved }
}

function groupIntoBranches(versionChecks: VersionCheck[]): CheckBranch[] {
  const branches: CheckBranch[] = []
  for (const versionCheck of versionChecks) {
    const matchingBranch = branches.find(
      (branch) => branch.shell === versionCheck.shell && sameExpected(branch.expected, versionCheck.expected),
    )
    if (matchingBranch) matchingBranch.majors.push(versionCheck.major)
    else branches.push({ majors: [versionCheck.major], shell: versionCheck.shell, expected: versionCheck.expected })
  }
  return branches
}

function intuneComparison(expected: ExpectedResult): { dataType: IntuneDataType; operand: number | string } {
  if (expected.type === 'integer') return { dataType: 'Int64', operand: expected.value }
  return { dataType: 'String', operand: String(expected.value) }
}

function assemblePlan(
  rule: Rule,
  odvs: ResolvedOdvs,
  branches: CheckBranch[],
  newerThan: string,
  newerBranch: NewerBranch,
  assumesAllVersions: boolean,
): RuleCheckPlan {
  const allExpected = [...branches.map((branch) => branch.expected), newerBranch.expected]
  const isRaw = allExpected.every((expected) => sameExpected(expected, allExpected[0]))
  const comparison = isRaw
    ? { reporting: 'raw' as const, ...intuneComparison(allExpected[0]) }
    : { reporting: 'boolean' as const, dataType: 'Boolean' as const, operand: true }

  return {
    kind: 'shell',
    id: rule.id,
    title: rule.title,
    settingName: settingNameFor(rule),
    architecture: rule.architecture,
    ...comparison,
    branches,
    newerThan,
    newerBranch,
    odvValues: odvs.values,
    exportedOdvs: odvs.exported,
    assumesAllVersions,
  }
}

function hasRunnableDefaultCheck(checkItem: CheckItem | null): boolean {
  const defaultCheck = checkItem?.default ?? null
  return Boolean(defaultCheck?.shell && defaultCheck.result)
}

function planForAllVersions(rule: Rule, checkItem: CheckItem | null, odvs: ResolvedOdvs): RuleCheckPlanResult {
  const defaultCheck = checkItem?.default ?? null
  if (!defaultCheck?.shell || !defaultCheck.result) return { problem: NO_DEFAULT_CHECK_PROBLEM }
  const newerBranch = resolveCheck(defaultCheck.shell, defaultCheck.result, odvs)
  if ('problem' in newerBranch) return newerBranch
  return assemblePlan(rule, odvs, [], OLDER_THAN_EVERY_MACOS_MAJOR, newerBranch, true)
}

export function planRuleCheck(
  rule: Rule,
  coveredVersions: string[],
  selected: OdvValues,
  options: PlanRuleCheckOptions = {},
): RuleCheckPlanResult {
  if (rule.assessment.status !== 'automated') return { problem: 'This rule is assessed manually.' }

  const group = options.platform ?? groupOfApplicability(rule.applicability)
  const checkItem = generatedCheckItem(rule, group, options.output)
  const listedVersions = listedGroupVersions(rule, group).sort(byMajorAscending)
  if (listedVersions.length === 0 && !options.assumeAllVersions) {
    return { problem: hasRunnableDefaultCheck(checkItem) ? NO_MACOS_VERSION_PROBLEM : NO_DEFAULT_CHECK_PROBLEM }
  }

  const odvs = resolveOdvs(rule, selected, checkItem, group)
  if ('problem' in odvs) return odvs

  if (listedVersions.length === 0) return planForAllVersions(rule, checkItem, odvs)

  const versionChecks: VersionCheck[] = []
  for (const version of listedVersions) {
    const versionCheck = resolveVersionCheck(checkItem, version, odvs)
    if ('problem' in versionCheck) return versionCheck
    const sameMajor = versionChecks.find((existing) => existing.major === versionCheck.major)
    if (sameMajor) {
      if (sameMajor.shell !== versionCheck.shell || !sameExpected(sameMajor.expected, versionCheck.expected)) {
        return { problem: `mSCP lists more than one different check for macOS ${versionCheck.major}.` }
      }
      continue
    }
    versionChecks.push(versionCheck)
  }

  const branches = groupIntoBranches(versionChecks)
  const highestListed = versionChecks[versionChecks.length - 1]
  const newerBranch: NewerBranch = { shell: highestListed.shell, expected: highestListed.expected }
  const coveredMajors = [...coveredVersions, ...listedVersions].map(majorOf)
  const newerThan = String(Math.max(...coveredMajors.map(Number)))

  return assemblePlan(rule, odvs, branches, newerThan, newerBranch, false)
}
