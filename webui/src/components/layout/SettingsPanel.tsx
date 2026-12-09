import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { SettingsIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTheme } from '../../hooks/useTheme'
import { useFilterStore } from '../../state/filterStore'
import type { ThemePreference } from '../../state/theme'
import { PAGE_SIZES, parsePageSize } from '../../state/urlState'
import type { ManifestSource } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { ExportImportControls } from '../selection/ExportImportControls'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

interface SegmentOption {
  value: string
  label: string
}

function SegmentedControl({
  label,
  value,
  options,
  onValueChange,
}: {
  label: string
  value: string
  options: readonly SegmentOption[]
  onValueChange: (value: string) => void
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(String(next))}
      className="flex flex-wrap gap-1 rounded-lg border border-border bg-panel p-1"
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          className={cn(
            'cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
            'text-foreground hover:bg-muted data-checked:bg-primary data-checked:text-primary-foreground',
          )}
        >
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

const PAGE_SIZE_OPTIONS: readonly SegmentOption[] = PAGE_SIZES.map((size) => ({
  value: String(size),
  label: size === 'all' ? 'Infinite scroll' : String(size),
}))

const APPEARANCE_OPTIONS: readonly SegmentOption[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match system' },
]

function RuleListsSection() {
  const size = useFilterStore((store) => store.size)
  const setSize = useFilterStore((store) => store.setSize)
  return (
    <SegmentedControl
      label="Rule lists"
      value={String(size)}
      options={PAGE_SIZE_OPTIONS}
      onValueChange={(next) => {
        const nextSize = parsePageSize(next)
        if (nextSize !== null) setSize(nextSize)
      }}
    />
  )
}

function AppearanceSection() {
  const { preference, setPreference } = useTheme()
  return (
    <SegmentedControl
      label="Appearance"
      value={preference}
      options={APPEARANCE_OPTIONS}
      onValueChange={(next) => setPreference(next as ThemePreference)}
    />
  )
}

interface SettingsSection {
  id: string
  heading: string
  help?: string
  render: (context: { rows: RuleRow[]; sources: ManifestSource[] }) => ReactNode
}

// Rendered from an array so more sections can be added without touching the panel.
const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: 'rule-lists',
    heading: 'Rule lists',
    help: 'How long rule lists are shown, everywhere in the toolkit.',
    render: () => <RuleListsSection />,
  },
  { id: 'appearance', heading: 'Appearance', render: () => <AppearanceSection /> },
  {
    id: 'settings-file',
    heading: 'Your settings file',
    help: 'Selected rules, organisation values and supporting-check choices. Use it to back up or share your setup.',
    render: ({ rows, sources }) => <ExportImportControls rows={rows} sources={sources} />,
  },
]

export function SettingsPanel({ rows, sources }: { rows: RuleRow[]; sources: ManifestSource[] }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="Settings"
        className="inline-flex items-center gap-2 rounded-md border border-control-border px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none"
      >
        <SettingsIcon className="size-4" aria-hidden="true" />
        <span className="hidden sm:inline">Settings</span>
      </PopoverTrigger>
      <PopoverContent>
        <PopoverTitle>Settings</PopoverTitle>
        <div className="mt-3 space-y-5">
          {SETTINGS_SECTIONS.map((section) => (
            <section key={section.id} aria-labelledby={`settings-${section.id}`} className="space-y-2">
              <h3 id={`settings-${section.id}`} className="text-sm font-semibold text-foreground">
                {section.heading}
              </h3>
              {section.help && <p className="text-xs text-muted-foreground">{section.help}</p>}
              {section.render({ rows, sources })}
            </section>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
