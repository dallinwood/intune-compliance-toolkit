import { useMemo } from 'react'
import { platformGroups, type PlatformGroup } from '../logic/platformGroups'
import { useGenerateWizardStore } from './generateWizardStore'

// The Generate wizard's chosen platform groups, in the platforms file's order.
// A chosen id the platforms file no longer lists is left out.
export function useChosenPlatformGroups(): PlatformGroup[] {
  const platformIds = useGenerateWizardStore((state) => state.platforms)
  return useMemo(() => platformGroups().filter((group) => platformIds.includes(group.id)), [platformIds])
}
