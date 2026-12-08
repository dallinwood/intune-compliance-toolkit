import type { RuleRow } from '../../types/rule-row'

export type GenerateOutput = 'compliance' | 'configuration' | 'remediation'

export const GENERATE_OUTPUTS: readonly GenerateOutput[] = ['compliance', 'configuration', 'remediation']

export const GENERATE_OUTPUT_LABELS: Record<GenerateOutput, string> = {
  compliance: 'Compliance policies',
  configuration: 'Configuration profiles',
  remediation: 'Remediation scripts',
}

export type GeneratePlatformId = 'macos' | 'windows'

export interface GeneratePlatform {
  id: GeneratePlatformId
  label: string
  target: string
  sourceNames: readonly string[]
}

export const GENERATE_PLATFORMS: readonly GeneratePlatform[] = [
  { id: 'macos', label: 'macOS', target: 'macOS', sourceNames: ['mscp'] },
  { id: 'windows', label: 'Windows 11', target: 'Windows', sourceNames: ['lockdown_cis_windows11'] },
]

export function platformById(id: GeneratePlatformId): GeneratePlatform {
  const platform = GENERATE_PLATFORMS.find((candidate) => candidate.id === id)
  if (platform === undefined) throw new Error(`Unknown Generate platform: "${id}".`)
  return platform
}

export function isRowOnPlatform(row: RuleRow, platform: GeneratePlatform): boolean {
  return platform.sourceNames.includes(row.sourceName)
}
