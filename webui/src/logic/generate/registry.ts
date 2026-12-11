import type { ManifestSource, Rule } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import type { ClassificationResult, GeneratableRule } from '../chunking'
import { platformGroupById, platformGroups, type IntunePlatform, type PlatformGroup } from '../platformGroups'
import type { SelectionEntry } from '../selectionEntry'
import type { VocabularyIndex } from '../vocabulary'
import type { BundleFile } from '../zipBundle'
import { macosComplianceGenerator } from './macosCompliance'
import type { GenerateOutput, GeneratePlatformId } from './platforms'
import type { RemediationPackaging } from './remediationPackages'
import { windowsComplianceGenerator } from './windowsCompliance'
import { windowsRemediationGenerator } from './windowsRemediation'

export interface GeneratorContext {
  platform: PlatformGroup
  // The versions the library lists on the platform, newest first.
  coveredVersions: string[]
  vocabularyIndex: VocabularyIndex
  sources: ManifestSource[]
  // Rules mSCP maps to no macOS version that the user chose to include for every version.
  allVersionsRuleIds: ReadonlySet<string>
  // Windows rules on the signed-in user's settings that the user chose to include although they run as SYSTEM.
  includeUserSettingRuleIds: ReadonlySet<string>
  // Whether Windows Remediations come as one package per section or per rule.
  remediationPackaging: RemediationPackaging
}

export interface Generator {
  output: GenerateOutput
  intunePlatform: IntunePlatform
  canGenerateRow(row: RuleRow, platform: PlatformGroup): boolean
  classify(rule: Rule, selection: SelectionEntry, context: GeneratorContext): ClassificationResult
  buildFiles(rules: GeneratableRule[], context: GeneratorContext): BundleFile[]
  // How many Intune resources buildFiles makes for the rules: compliance policies or remediation packages.
  countResources(rules: GeneratableRule[], context: GeneratorContext): number
}

export const GENERATORS: readonly Generator[] = [macosComplianceGenerator, windowsComplianceGenerator, windowsRemediationGenerator]

// A group gets a generator only for the outputs its platforms file entry lists.
function generatorForGroup(output: GenerateOutput, group: PlatformGroup): Generator | null {
  if (group.outputs[output] === undefined) return null
  return GENERATORS.find((generator) => generator.output === output && generator.intunePlatform === group.intunePlatform) ?? null
}

export function generatorFor(output: GenerateOutput, platformId: GeneratePlatformId): Generator | null {
  return generatorForGroup(output, platformGroupById(platformId))
}

export function isOutputSupported(output: GenerateOutput): boolean {
  return platformGroups().some((group) => generatorForGroup(output, group) !== null)
}

export function isOutputSupportedOn(output: GenerateOutput, platform: GeneratePlatformId): boolean {
  return generatorFor(output, platform) !== null
}

export function isPlatformSupported(platform: GeneratePlatformId, outputs: readonly GenerateOutput[]): boolean {
  return outputs.some((output) => isOutputSupportedOn(output, platform))
}

// The chosen outputs that no chosen platform can build.
export function unsupportedOutputs(outputs: readonly GenerateOutput[], platformIds: readonly GeneratePlatformId[]): GenerateOutput[] {
  return outputs.filter((output) => !platformIds.some((platformId) => isOutputSupportedOn(output, platformId)))
}
