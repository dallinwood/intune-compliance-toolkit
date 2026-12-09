import type { ManifestSource, Rule } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import type { ClassificationResult, GeneratableRule } from '../chunking'
import type { SelectionEntry } from '../selectionEntry'
import type { VocabularyIndex } from '../vocabulary'
import type { BundleFile } from '../zipBundle'
import { macosComplianceGenerator } from './macosCompliance'
import type { GenerateOutput, GeneratePlatformId } from './platforms'

export interface GeneratorContext {
  coveredVersions: string[]
  vocabularyIndex: VocabularyIndex
  sources: ManifestSource[]
  // Rules mSCP maps to no macOS version that the user chose to include for every version.
  allVersionsRuleIds: ReadonlySet<string>
}

export interface Generator {
  output: GenerateOutput
  platform: GeneratePlatformId
  canGenerateRow(row: RuleRow): boolean
  classify(rule: Rule, selection: SelectionEntry, context: GeneratorContext): ClassificationResult
  buildFiles(rules: GeneratableRule[], context: GeneratorContext): BundleFile[]
}

export const GENERATORS: readonly Generator[] = [macosComplianceGenerator]

export function generatorFor(output: GenerateOutput, platform: GeneratePlatformId): Generator | null {
  return GENERATORS.find((generator) => generator.output === output && generator.platform === platform) ?? null
}

export function isOutputSupported(output: GenerateOutput): boolean {
  return GENERATORS.some((generator) => generator.output === output)
}

export function isOutputSupportedOn(output: GenerateOutput, platform: GeneratePlatformId): boolean {
  return generatorFor(output, platform) !== null
}

export function isPlatformSupported(platform: GeneratePlatformId, outputs: readonly GenerateOutput[]): boolean {
  return outputs.some((output) => isOutputSupportedOn(output, platform))
}
