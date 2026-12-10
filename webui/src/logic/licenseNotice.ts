import type { ManifestSource } from '../types/library'

// One line crediting a source's rights holder, taken from the manifest so no
// source is named in code.
export function licenseNoticeFor(sourceName: string, sources: readonly ManifestSource[]): string {
  const source = sources.find((candidate) => candidate.name === sourceName)
  if (source === undefined) return `${sourceName}: licence details are not recorded.`
  const { license } = source
  const modifiedNote = license.modified ? ', modified by intune-compliance-toolkit' : ''
  return `${source.display_name}: ${license.rights_holder}, licensed under ${license.name} (${license.url})${modifiedNote}.`
}

export function distinctLicenseNotices(notices: readonly string[]): string[] {
  return [...new Set(notices)].sort()
}

export function licenseNoticesOfPlans(plans: readonly { licenseNotice: string }[]): string[] {
  return distinctLicenseNotices(plans.map((plan) => plan.licenseNotice))
}

export function licenseCommentLines(notices: readonly string[]): string[] {
  return notices.map((notice) => `# Source licence: ${notice}`)
}

export function licenseReadmeLines(plans: readonly { licenseNotice: string }[]): string[] {
  return licenseNoticesOfPlans(plans).map((notice) => `- Source licence: ${notice}`)
}
