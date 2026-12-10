export type GenerateOutput = 'compliance' | 'configuration' | 'remediation'

export const GENERATE_OUTPUTS: readonly GenerateOutput[] = ['compliance', 'configuration', 'remediation']

export const GENERATE_OUTPUT_LABELS: Record<GenerateOutput, string> = {
  compliance: 'Compliance policies',
  configuration: 'Configuration profiles',
  remediation: 'Remediation scripts',
}

// A platform group id from baselines/_platforms.json (see logic/platformGroups.ts).
export type GeneratePlatformId = string
