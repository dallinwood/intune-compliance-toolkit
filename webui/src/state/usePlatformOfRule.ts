import { useCallback } from 'react'
import { firstChosenGroupOfRow, type PlatformGroup } from '../logic/platformGroups'
import { useRuleMappings } from './mappingsContext'
import { useChosenPlatformGroups } from './useChosenPlatformGroups'

// The first chosen platform a rule is on, the one its values are read against when it is on several.
export function usePlatformOfRule(): (ruleId: string) => PlatformGroup | undefined {
  const chosenGroups = useChosenPlatformGroups()
  const { rowsById } = useRuleMappings()
  return useCallback(
    (ruleId) => {
      const row = rowsById.get(ruleId)
      return row === undefined ? undefined : firstChosenGroupOfRow(row, chosenGroups)
    },
    [rowsById, chosenGroups],
  )
}
