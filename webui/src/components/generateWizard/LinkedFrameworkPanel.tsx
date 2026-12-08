import { useId, useState } from 'react'
import { Switch } from '@base-ui/react/switch'
import type { LinkedGroup } from '../../logic/generate/scope'
import { pluralize } from '../../lib/format'
import { upstreamRuleId } from '../../logic/ruleDisplay'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureChevron } from '@/components/ui/disclosure-chevron'
import { cn } from '@/lib/utils'
import { ReviewRuleList, type ReviewRuleListProps } from './ScopeGroupPanel'

const SHOWN_LINKING_CONTROL_COUNT = 12

export interface LinkedFrameworkPanelProps extends ReviewRuleListProps {
  group: LinkedGroup
  label: string
  onSetEnabled: (enabled: boolean) => void
}

export function LinkedFrameworkPanel({ group, label, onSetEnabled, ...listProps }: LinkedFrameworkPanelProps) {
  const [isOpen, setIsOpen] = useState(false)
  const bodyId = useId()
  const linkingControls = group.linkingControlIds.map(upstreamRuleId)
  const hiddenControlCount = linkingControls.length - SHOWN_LINKING_CONTROL_COUNT
  const subtitle = [
    `Linked via ${pluralize(linkingControls.length, 'shared control', 'shared controls')}`,
    group.enabled ? null : 'turned off',
  ]
    .filter((part) => part !== null)
    .join(' · ')

  return (
    <section
      data-testid="linked-framework"
      aria-label={label}
      className={cn('overflow-hidden rounded-lg border border-border bg-panel', !group.enabled && 'opacity-80')}
    >
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Switch.Root
          checked={group.enabled}
          onCheckedChange={(checked) => onSetEnabled(checked)}
          aria-label={`Include ${label}`}
          className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-muted-foreground/40 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-focus-ring data-checked:bg-primary"
        >
          <Switch.Thumb className="size-4 rounded-full bg-background shadow-sm transition-transform data-checked:translate-x-4" />
        </Switch.Root>
        <div className="min-w-40 flex-1">
          <h4 className="text-sm font-semibold break-words text-foreground">{label}</h4>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <Badge className={group.enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}>
          {`+${pluralize(group.ruleCount, 'rule', 'rules')}`}
        </Badge>
        <Button type="button" variant="ghost" size="xs" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => setIsOpen(!isOpen)}>
          <DisclosureChevron isOpen={isOpen} />
          {isOpen ? 'Hide rules' : 'Show rules'}
        </Button>
      </div>
      <div id={bodyId} hidden={!isOpen}>
        {isOpen && (
          <>
            {linkingControls.length > 0 && (
              <p className="border-t border-border px-4 py-2 text-xs break-words text-muted-foreground">
                {`Through ${linkingControls.slice(0, SHOWN_LINKING_CONTROL_COUNT).join(', ')}`}
                {hiddenControlCount > 0 && ` and ${hiddenControlCount} more`}
              </p>
            )}
            <ReviewRuleList {...listProps} />
          </>
        )}
      </div>
    </section>
  )
}
