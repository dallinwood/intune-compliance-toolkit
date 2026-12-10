import { platformGroups, type PlatformGroup } from '../logic/platformGroups'
import { useGenerateWizardStore } from './generateWizardStore'

// The Generate wizard's chosen platform group; undefined when none is chosen
// or the chosen id is no longer in the platforms file.
export function useChosenPlatformGroup(): PlatformGroup | undefined {
  const platformId = useGenerateWizardStore((state) => state.platform)
  return platformGroups().find((group) => group.id === platformId)
}
