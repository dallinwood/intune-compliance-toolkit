import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export interface WizardFooterProps {
  left?: ReactNode
  hint?: ReactNode
  // className lets a step show its primary action here only at some widths.
  primary: { label: string; disabled: boolean; onClick: () => void; className?: string }
}

export function WizardFooter({ left, hint, primary }: WizardFooterProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-panel px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {left}
        {hint !== undefined && <span className="text-sm text-muted-foreground">{hint}</span>}
      </div>
      <Button size="lg" disabled={primary.disabled} onClick={primary.onClick} className={primary.className}>
        {primary.label}
      </Button>
    </div>
  )
}
