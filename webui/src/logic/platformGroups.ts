import type { PlatformsFileEntry } from '../types/platforms'
import type { RuleRow } from '../types/rule-row'
import type { Applicability } from '../types/library'
import { parseVersionKey, versionKey } from './applicability'
import { GENERATE_OUTPUTS, type GenerateOutput } from './generate/platforms'

// The Generate step's platforms come from baselines/_platforms.json, never
// from code that names a source. A rule is on a platform when one of its
// applicability entries matches one of the group's terms.
// Design: docs/superpowers/specs/2026-12-10-windows-generators-design.md, goals 1 and 2.

export type IntunePlatform = PlatformsFileEntry['intune_platform']

export interface PlatformGroup {
  id: string
  label: string
  // A version key exactly as versionKey writes it ("Windows 11"), or a bare
  // target ("macOS") that matches every version of that target.
  terms: string[]
  intunePlatform: IntunePlatform
  // The script languages each supported output accepts; an output missing here is Unsupported.
  outputs: Partial<Record<GenerateOutput, string[]>>
  systemContextMarkers: string[]
}

const INTUNE_PLATFORMS: readonly IntunePlatform[] = ['macos', 'windows']
const PLATFORM_ID_PATTERN = /^[a-z0-9_]+$/
const ENTRY_KEYS = ['id', 'label', 'terms', 'intune_platform', 'outputs', 'system_context_markers']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' && item.length > 0)
}

function entryProblem(entry: unknown, path: string, usedIds: Set<string>, platformIdByTerm: Map<string, string>): string | null {
  if (!isRecord(entry)) return `${path} must be an object`
  const unknownKey = Object.keys(entry).find((key) => !ENTRY_KEYS.includes(key))
  if (unknownKey !== undefined) return `${path} has unknown key "${unknownKey}"`
  if (typeof entry.id !== 'string' || !PLATFORM_ID_PATTERN.test(entry.id)) return `${path}.id must be lowercase letters, digits or "_"`
  if (usedIds.has(entry.id)) return `${path}.id "${entry.id}" is already used`
  usedIds.add(entry.id)
  if (typeof entry.label !== 'string' || entry.label.length === 0) return `${path}.label must be non-empty text`
  if (!isTextList(entry.terms) || entry.terms.length === 0) return `${path}.terms must be a non-empty list of text`
  // Mirrors platform_consistency_errors in tools/validate_library.py: a term belongs to one platform.
  for (const term of entry.terms) {
    const owningPlatformId = platformIdByTerm.get(term)
    if (owningPlatformId !== undefined && owningPlatformId !== entry.id) {
      return `${path}.terms: "${term}" is already listed under "${owningPlatformId}"`
    }
    platformIdByTerm.set(term, entry.id)
  }
  if (!INTUNE_PLATFORMS.includes(entry.intune_platform as IntunePlatform)) return `${path}.intune_platform must be "macos" or "windows"`
  if (!isRecord(entry.outputs)) return `${path}.outputs must be an object`
  for (const [output, languages] of Object.entries(entry.outputs)) {
    if (!GENERATE_OUTPUTS.includes(output as GenerateOutput)) return `${path}.outputs has unknown output "${output}"`
    if (!isTextList(languages) || languages.length === 0) return `${path}.outputs.${output} must be a non-empty list of text`
  }
  if (!isTextList(entry.system_context_markers)) return `${path}.system_context_markers must be a list of text`
  return null
}

function groupFromEntry(entry: PlatformsFileEntry): PlatformGroup {
  return {
    id: entry.id,
    label: entry.label,
    terms: entry.terms,
    intunePlatform: entry.intune_platform,
    outputs: entry.outputs,
    systemContextMarkers: entry.system_context_markers,
  }
}

export function parsePlatformsFile(value: unknown): { groups: PlatformGroup[] } | { error: string } {
  if (!isRecord(value)) return { error: 'the file must hold a JSON object' }
  if (value.schema_version !== 1) return { error: 'schema_version must be 1' }
  const unknownTopLevelKey = Object.keys(value).find((key) => key !== 'schema_version' && key !== 'platforms')
  if (unknownTopLevelKey !== undefined) return { error: `unknown top-level key "${unknownTopLevelKey}"` }
  if (!Array.isArray(value.platforms)) return { error: 'platforms must be a list' }
  const usedIds = new Set<string>()
  const platformIdByTerm = new Map<string, string>()
  for (const [position, entry] of value.platforms.entries()) {
    const problem = entryProblem(entry, `platforms[${position}]`, usedIds, platformIdByTerm)
    if (problem !== null) return { error: problem }
  }
  return { groups: (value.platforms as PlatformsFileEntry[]).map(groupFromEntry) }
}

let installedGroups: readonly PlatformGroup[] = []

// Set once at startup, before any rule row is built, the same way
// setRuleOverlays installs the overlays.
export function setPlatformGroups(groups: PlatformGroup[]): void {
  installedGroups = groups
}

export function platformGroups(): readonly PlatformGroup[] {
  return installedGroups
}

export function platformGroupById(id: string): PlatformGroup {
  const group = installedGroups.find((candidate) => candidate.id === id)
  if (group === undefined) throw new Error(`Unknown platform: "${id}".`)
  return group
}

export function groupMatchesVersionKey(group: PlatformGroup, target: string, version: string | null): boolean {
  return group.terms.some((term) => term === target || (version !== null && term === versionKey(target, version)))
}

export function isApplicabilityOnGroup(applicability: Applicability, group: PlatformGroup): boolean {
  return applicability.some((entry) => entry.target !== null && groupMatchesVersionKey(group, entry.target, entry.version))
}

export function isRowOnGroup(row: RuleRow, group: PlatformGroup): boolean {
  return isApplicabilityOnGroup(row.applicability, group)
}

// The first group, in file order, that the applicability is on.
export function groupOfApplicability(applicability: Applicability): PlatformGroup | null {
  return installedGroups.find((group) => isApplicabilityOnGroup(applicability, group)) ?? null
}

// A term with a space is either a version key ("Windows 11", target before
// the last space) or a bare target that contains a space ("Microsoft 365").
// The term alone cannot tell which, so both readings are offered; a target
// the rules never use simply finds no check items.
export function groupTargets(group: PlatformGroup): string[] {
  const targets = group.terms.flatMap((term) => (term.includes(' ') ? [parseVersionKey(term).target, term] : [term]))
  return [...new Set(targets)]
}

export function scriptLanguagesOf(group: PlatformGroup): ReadonlySet<string> {
  return new Set(Object.values(group.outputs).flat())
}

// The languages one output accepts on the group; with no output known, every
// language any of its outputs accepts.
export function outputLanguagesOf(group: PlatformGroup, output?: GenerateOutput): ReadonlySet<string> {
  if (output === undefined) return scriptLanguagesOf(group)
  return new Set(group.outputs[output] ?? [])
}

// Every group the applicability is on, in file order.
export function groupsOfApplicability(applicability: Applicability): PlatformGroup[] {
  return installedGroups.filter((group) => isApplicabilityOnGroup(applicability, group))
}

// Whether an output on the group can script the row: an automated rule on the
// group with a check in one of the languages the output accepts there.
export function canScriptRowFor(row: RuleRow, group: PlatformGroup, output: GenerateOutput): boolean {
  const languages = outputLanguagesOf(group, output)
  return isRowOnGroup(row, group) && row.assessment.status === 'automated' && row.checkTypes.some((language) => languages.has(language))
}

// The groups the row is on, in the order given.
export function chosenGroupsOfRow(row: RuleRow, groups: readonly PlatformGroup[]): PlatformGroup[] {
  return groups.filter((group) => isRowOnGroup(row, group))
}

export function firstChosenGroupOfRow(row: RuleRow, groups: readonly PlatformGroup[]): PlatformGroup | undefined {
  return groups.find((group) => isRowOnGroup(row, group))
}

// Per-rule choices are kept per platform, because the same rule can be left out on one platform and built on another.
export function rulePlatformKey(ruleId: string, platformId: string): string {
  return `${platformId}:${ruleId}`
}
