import { cn } from '@/lib/utils'

export interface MappingSwitchProps {
  followRelated: boolean
  onSetFollowRelated: (followRelated: boolean) => void
}

const OPTIONS = [
  { label: 'Supported only', followRelated: false },
  { label: '+ Related', followRelated: true },
] as const

export function MappingSwitch({ followRelated, onSetFollowRelated }: MappingSwitchProps) {
  return (
    <div role="group" aria-label="Mapping" className="w-full space-y-2 rounded-lg border border-border bg-panel p-3 md:w-72 md:shrink-0">
      <h3 className="text-sm font-semibold text-foreground">Mapping</h3>
      <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1">
        {OPTIONS.map((option) => {
          const isActive = followRelated === option.followRelated
          return (
            <button
              key={option.label}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSetFollowRelated(option.followRelated)}
              className={cn(
                'rounded-sm px-2 py-1 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                isActive ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-background',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground">Related also adds looser matches, for example through NIST SP 800-171.</p>
    </div>
  )
}
