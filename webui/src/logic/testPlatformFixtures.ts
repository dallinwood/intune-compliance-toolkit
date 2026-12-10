// Shared by the tests only; nothing in the app imports it.
import { readFileSync } from 'node:fs'
import { parsePlatformsFile, setPlatformGroups, type PlatformGroup } from './platformGroups'

const BASELINES_DIRECTORY = new URL('../../../baselines/', import.meta.url)

export function readCommittedPlatformsJson(): unknown {
  return JSON.parse(readFileSync(new URL('_platforms.json', BASELINES_DIRECTORY), 'utf8'))
}

// The committed baselines/_platforms.json, so tests see the groups the app loads.
export function committedPlatformGroups(): PlatformGroup[] {
  const parsed = parsePlatformsFile(readCommittedPlatformsJson())
  if ('error' in parsed) throw new Error(`Committed platforms file is invalid: ${parsed.error}`)
  return parsed.groups
}

export function installCommittedPlatformGroups(): void {
  setPlatformGroups(committedPlatformGroups())
}

export function committedPlatformGroup(id: string): PlatformGroup {
  const group = committedPlatformGroups().find((candidate) => candidate.id === id)
  if (group === undefined) throw new Error(`The committed platforms file has no "${id}" group.`)
  return group
}
