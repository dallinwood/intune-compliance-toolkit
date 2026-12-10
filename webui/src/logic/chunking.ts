import type { Rule } from '../types/library'
import { serializeRulesJson } from './bundleFiles'
import { planRuleCheck, type PlanRuleCheckOptions, type RuleCheckPlan } from './checkPlan'
import type { PlatformGroup } from './platformGroups'
import type { PowerShellRulePlan } from './powershellPlan'
import { GENERATION_LIMITS } from './limitsConfig'
import { additionalInfoFor, manualReasonText } from './manualAttestationReport'
import { displayWithOdvs, resolveOdvValue, usableOdvValues } from './odv'
import { buildRuleEntry, type IntuneRuleEntry } from './rulesJsonGen'
import { compareNatural } from './naturalOrder'
import type { OdvValues, SelectionEntry } from './selectionEntry'
import { compareGroupKeys, termGroupKey, type VocabularyIndex } from './vocabulary'

// Nothing here depends on the kind; each generator's script writer reads its own (plansOfKind).
export type GeneratedPlan = RuleCheckPlan | PowerShellRulePlan

export function plansOfKind<Kind extends GeneratedPlan['kind']>(
  rules: readonly { plan: GeneratedPlan }[],
  kind: Kind,
): Extract<GeneratedPlan, { kind: Kind }>[] {
  return rules.map(({ plan }) => {
    if (plan.kind !== kind) throw new Error(`Expected a ${kind} plan for ${plan.id}, got a ${plan.kind} plan.`)
    return plan as Extract<GeneratedPlan, { kind: Kind }>
  })
}

export interface GeneratableRule {
  id: string
  title: string
  section: string
  sectionPath: string[]
  upstreamId: string
  sourceName: string
  releaseTag: string
  plan: GeneratedPlan
  ruleEntry: IntuneRuleEntry
}

export interface ManualAttestationEntry {
  id: string
  title: string
  reason: string
  // The check's additional_info from mSCP, appended after the reason.
  additionalInfo: string | null
  // Selected automated rules and included supporting checks that support this control; the
  // screen fills it in after classifying. Empty means no automated support.
  automatedSupportRuleIds: string[]
}

export interface BlockedEntry {
  id: string
  title: string
  reason: string
  // True for a supporting check pulled in by the user's choice, not selected.
  supportingCheck: boolean
}

export type ClassificationResult =
  | { kind: 'generatable'; rule: GeneratableRule }
  | { kind: 'manual'; entry: ManualAttestationEntry }
  | { kind: 'blocked'; entry: BlockedEntry }

export function sectionOf(rule: Rule): string {
  return rule.section_path[0]
}

// Decides, for one enabled selection with its full rule JSON already
// fetched, whether it goes into a generated script, needs manual
// attestation, or is blocked on an organization value. Blocked rules gate
// the download; they are never quietly moved to the manual list, and an
// invalid stored value is never quietly replaced by the recommended one.
export function classifyRule(
  rule: Rule,
  selection: SelectionEntry,
  coveredVersions: string[],
  index: VocabularyIndex,
  planOptions: PlanRuleCheckOptions = {},
): ClassificationResult {
  return classifyRuleWithPlanner(rule, selection, index, planOptions.platform, (odvValues) =>
    planRuleCheck(rule, coveredVersions, odvValues, planOptions),
  )
}

// The same decision with the platform's own planner, which receives the
// resolved organization values.
export function classifyRuleWithPlanner(
  rule: Rule,
  selection: SelectionEntry,
  index: VocabularyIndex,
  platform: PlatformGroup | undefined,
  planRule: (odvValues: OdvValues) => GeneratedPlan | { problem: string },
): ClassificationResult {
  const manual = (reason: string): ClassificationResult => {
    const displayOdvs = usableOdvValues(rule, selection.odvValues, platform)
    return {
      kind: 'manual',
      entry: {
        id: rule.id,
        title: displayWithOdvs(rule.title, displayOdvs),
        reason,
        additionalInfo: additionalInfoFor(rule, displayOdvs, platform),
        automatedSupportRuleIds: [],
      },
    }
  }
  const blocked = (reason: string): ClassificationResult => ({
    kind: 'blocked',
    entry: { id: rule.id, title: displayWithOdvs(rule.title, {}), reason, supportingCheck: false },
  })

  if (rule.assessment.status === 'manual') return manual(manualReasonText(rule.assessment.manual_reason, index))

  const odvValues: OdvValues = {}
  for (const odv of rule.odvs) {
    const label = rule.odvs.length > 1 ? ` "${odv.name}"` : ''
    const resolution = resolveOdvValue(rule, odv, selection.odvValues, platform)
    if (resolution.kind === 'missing') return blocked(`Needs an organization value${label}`)
    if (resolution.kind === 'invalid') return blocked(`Organization value${label} is invalid: ${resolution.reason}`)
    odvValues[odv.name] = resolution.value
  }

  const plan = planRule(odvValues)
  if ('problem' in plan) return manual(plan.problem)

  return {
    kind: 'generatable',
    rule: {
      id: rule.id,
      title: displayWithOdvs(rule.title, plan.odvValues),
      section: sectionOf(rule),
      sectionPath: rule.section_path,
      upstreamId: rule.source.upstream_rule_id,
      sourceName: rule.source.name,
      releaseTag: rule.source.release_tag,
      plan,
      ruleEntry: buildRuleEntry(plan, rule),
    },
  }
}

export interface Chunk {
  sourceName: string
  releaseTag: string
  section: string
  partNumber: number | null
  partCount: number
  // Upstream ids of the first and last rule, which name a split part's range.
  firstRuleId: string
  lastRuleId: string
  rules: GeneratableRule[]
  ruleEntries: IntuneRuleEntry[]
}

export interface PackOptions {
  // Renders a chunk's discovery script, so the script-size cap is measured on what is written.
  scriptFor: (rules: GeneratableRule[]) => string
  maxRulesPerChunk?: number
  maxBytesPerChunk?: number
  maxScriptBytesPerChunk?: number
}

interface ResolvedLimits {
  scriptFor: (rules: GeneratableRule[]) => string
  maxRulesPerChunk: number
  maxBytesPerChunk: number
  maxScriptBytesPerChunk: number
}

interface ChunkGroup {
  sourceName: string
  releaseTag: string
  section: string
  rules: GeneratableRule[]
}

// Sections follow the vocabulary's order. Grouped section codes sort
// together but still get their own chunks, because file names use the raw
// code.
function groupRules(rules: GeneratableRule[], index: VocabularyIndex): ChunkGroup[] {
  const compareSectionGroups = compareGroupKeys(index, 'sections')
  const sectionGroupKey = (section: string) => termGroupKey(index, 'sections', section)
  const groupsByKey = new Map<string, ChunkGroup>()
  for (const rule of rules) {
    const key = JSON.stringify([rule.sourceName, rule.releaseTag, rule.section])
    const group = groupsByKey.get(key)
    if (group) group.rules.push(rule)
    else groupsByKey.set(key, { sourceName: rule.sourceName, releaseTag: rule.releaseTag, section: rule.section, rules: [rule] })
  }
  return [...groupsByKey.values()].sort(
    (left, right) =>
      left.sourceName.localeCompare(right.sourceName) ||
      left.releaseTag.localeCompare(right.releaseTag) ||
      compareSectionGroups(sectionGroupKey(left.section), sectionGroupKey(right.section)) ||
      left.section.localeCompare(right.section),
  )
}

function assertUniqueSettingNames(rules: GeneratableRule[]): void {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const rule of rules) {
    const settingName = rule.ruleEntry.SettingName
    if (seen.has(settingName)) duplicates.add(settingName)
    seen.add(settingName)
  }
  if (duplicates.size > 0) {
    throw new Error(
      `Duplicate SettingName within one policy: ${[...duplicates].join(', ')} (Intune requires a unique SettingName per policy).`,
    )
  }
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

function fitsWithinCaps(rules: GeneratableRule[], limits: ResolvedLimits): boolean {
  if (rules.length === 0) return true
  if (rules.length > limits.maxRulesPerChunk) return false
  if (utf8ByteLength(serializeRulesJson(rules.map((rule) => rule.ruleEntry))) > limits.maxBytesPerChunk) return false
  if (utf8ByteLength(limits.scriptFor(rules)) > limits.maxScriptBytesPerChunk) return false
  return true
}

function splitEvenlyByCount<T>(items: T[], chunkCount: number): T[][] {
  const groups: T[][] = []
  const baseSize = Math.floor(items.length / chunkCount)
  const remainder = items.length % chunkCount
  let startIndex = 0
  for (let groupIndex = 0; groupIndex < chunkCount; groupIndex += 1) {
    const size = baseSize + (groupIndex < remainder ? 1 : 0)
    groups.push(items.slice(startIndex, startIndex + size))
    startIndex += size
  }
  return groups.filter((group) => group.length > 0)
}

function greedyGroupCount(rules: GeneratableRule[], limits: ResolvedLimits): number {
  let count = 0
  let current: GeneratableRule[] = []
  for (const rule of rules) {
    const candidate = [...current, rule]
    if (current.length > 0 && !fitsWithinCaps(candidate, limits)) {
      count += 1
      current = [rule]
    } else {
      current = candidate
    }
  }
  if (current.length > 0) count += 1
  return count
}

// Packs one group's rules into as few, as evenly sized chunks as possible:
// finds the minimum chunk count a greedy fill needs, then redistributes the
// rules evenly by count across that many chunks (180 rules against a 95-rule
// cap becomes 90 + 90, not 95 + 85). The count only grows further if an even
// split breaks a byte cap. The per-rule check guarantees termination: once
// every rule fits alone, one rule per chunk always succeeds.
function packGroup(rules: GeneratableRule[], limits: ResolvedLimits): GeneratableRule[][] {
  for (const rule of rules) {
    if (!fitsWithinCaps([rule], limits)) {
      throw new Error(
        `Rule ${rule.id} alone exceeds a per-chunk limit (max ${limits.maxRulesPerChunk} settings, ` +
          `${limits.maxBytesPerChunk} rules-JSON bytes, ${limits.maxScriptBytesPerChunk} discovery-script bytes) and cannot be packed.`,
      )
    }
  }

  let chunkCount = greedyGroupCount(rules, limits)
  while (true) {
    const groups = splitEvenlyByCount(rules, chunkCount)
    if (groups.every((group) => fitsWithinCaps(group, limits))) return groups
    chunkCount += 1
  }
}

function sameSectionPath(left: GeneratableRule, right: GeneratableRule): boolean {
  return left.sectionPath.length === right.sectionPath.length && left.sectionPath.every((part, position) => part === right.sectionPath[position])
}

// Consecutive rules sharing the full section path, i.e. one lowest-level subsection each.
function subsectionBlocks(sortedRules: GeneratableRule[]): GeneratableRule[][] {
  const blocks: GeneratableRule[][] = []
  for (const rule of sortedRules) {
    const lastBlock = blocks[blocks.length - 1]
    if (lastBlock !== undefined && sameSectionPath(lastBlock[0], rule)) lastBlock.push(rule)
    else blocks.push([rule])
  }
  return blocks
}

// Fills parts with whole subsections. A subsection that fits alone but not
// in the current part starts a new part; only a subsection that alone exceeds
// a cap is split, evenly, by packGroup.
function packSubsections(sortedRules: GeneratableRule[], limits: ResolvedLimits): GeneratableRule[][] {
  const parts: GeneratableRule[][] = []
  let current: GeneratableRule[] = []
  const closeCurrentPart = () => {
    if (current.length > 0) parts.push(current)
    current = []
  }
  for (const block of subsectionBlocks(sortedRules)) {
    if (!fitsWithinCaps(block, limits)) {
      closeCurrentPart()
      parts.push(...packGroup(block, limits))
    } else if (fitsWithinCaps([...current, ...block], limits)) {
      current = [...current, ...block]
    } else {
      closeCurrentPart()
      current = block
    }
  }
  closeCurrentPart()
  return parts
}

// One chunk becomes one Intune policy. Rules are grouped by source, release
// and top-level section, and a group is never merged with another even when
// there is spare room, so each bundle file covers one recognizable section.
export function packChunks(rules: GeneratableRule[], index: VocabularyIndex, options: PackOptions): Chunk[] {
  const limits: ResolvedLimits = {
    scriptFor: options.scriptFor,
    maxRulesPerChunk: options.maxRulesPerChunk ?? GENERATION_LIMITS.maxRulesPerChunk,
    maxBytesPerChunk: options.maxBytesPerChunk ?? GENERATION_LIMITS.maxRulesJsonBytesPerChunk,
    maxScriptBytesPerChunk: options.maxScriptBytesPerChunk ?? GENERATION_LIMITS.maxScriptBytesPerChunk,
  }

  const chunks: Chunk[] = []
  for (const group of groupRules(rules, index)) {
    const sortedRules = [...group.rules].sort((left, right) => compareNatural(left.upstreamId, right.upstreamId))
    // Checked across the whole group, before sizing, because the script
    // generator would otherwise fail first with a less specific message.
    assertUniqueSettingNames(sortedRules)
    const parts = packSubsections(sortedRules, limits)
    parts.forEach((partRules, partIndex) => {
      chunks.push({
        sourceName: group.sourceName,
        releaseTag: group.releaseTag,
        section: group.section,
        partNumber: parts.length > 1 ? partIndex + 1 : null,
        partCount: parts.length,
        firstRuleId: partRules[0].upstreamId,
        lastRuleId: partRules[partRules.length - 1].upstreamId,
        rules: partRules,
        ruleEntries: partRules.map((rule) => rule.ruleEntry),
      })
    })
  }
  return chunks
}
