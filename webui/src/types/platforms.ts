// Mirrors baselines/_platforms.schema.json: the hand-edited platform groups
// the Generate step offers. Field names stay snake_case as in the JSON.

export interface PlatformsFileEntry {
  id: string
  label: string
  terms: string[]
  intune_platform: 'macos' | 'windows'
  outputs: Partial<Record<'compliance' | 'configuration' | 'remediation', string[]>>
  system_context_markers: string[]
}

export interface PlatformsFile {
  schema_version: 1
  platforms: PlatformsFileEntry[]
}
