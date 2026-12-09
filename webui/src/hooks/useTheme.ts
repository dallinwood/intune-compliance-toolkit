import { useSyncExternalStore } from 'react'
import { browserThemeController, type Theme, type ThemePreference } from '../state/theme'

export function useTheme(): {
  theme: Theme
  preference: ThemePreference
  setTheme: (theme: Theme) => void
  setPreference: (preference: ThemePreference) => void
} {
  const controller = browserThemeController()
  const theme = useSyncExternalStore(controller.subscribe, controller.getTheme)
  const preference = useSyncExternalStore(controller.subscribe, controller.getPreference)
  return { theme, preference, setTheme: controller.setTheme, setPreference: controller.setPreference }
}
