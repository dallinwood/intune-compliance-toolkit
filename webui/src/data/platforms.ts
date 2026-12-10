import { parsePlatformsFile, type PlatformGroup } from '../logic/platformGroups'

const PLATFORMS_PATH = 'baselines/_platforms.json'

// Never rejects: the library stays browsable without the platforms file, and
// Generate then offers no platform, with a warning saying why.
export async function fetchPlatforms(): Promise<{ groups: PlatformGroup[]; warning: string | null }> {
  const unavailable = (reason: string) => ({
    groups: [],
    warning: `Generate platforms could not be loaded (${reason}), so nothing can be generated.`,
  })

  let response: Response
  try {
    response = await fetch(`${import.meta.env.BASE_URL}${PLATFORMS_PATH}`)
  } catch (error: unknown) {
    return unavailable(`${PLATFORMS_PATH}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!response.ok) return unavailable(`${PLATFORMS_PATH}: ${response.status} ${response.statusText}`.trim())

  let value: unknown
  try {
    // A dev server may answer a missing file with its HTML fallback page and
    // a 200, so a parse failure is the real signal, not only the status.
    value = await response.json()
  } catch {
    return unavailable(`${PLATFORMS_PATH} is not valid JSON`)
  }

  const parsed = parsePlatformsFile(value)
  if ('error' in parsed) return unavailable(`${PLATFORMS_PATH}: ${parsed.error}`)
  return { groups: parsed.groups, warning: null }
}
