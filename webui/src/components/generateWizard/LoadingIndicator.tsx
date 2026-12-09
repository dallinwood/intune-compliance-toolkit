import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface LoadProgress {
  loadedCount: number
  totalCount: number
}

export interface LoadingIndicatorProps {
  label: string
  // Known when the number of things being fetched is; otherwise the indicator is a spinner.
  progress?: LoadProgress
  // Grey placeholder rows where the content will appear.
  skeletonRowCount?: number
  // Inline sits in a line of text; block stands in for a whole list.
  layout?: 'inline' | 'block'
  className?: string
}

// Animations are motion-safe only, so a reduced-motion user sees a still spinner icon and still bars.
export function LoadingIndicator({ label, progress, skeletonRowCount = 0, layout = 'block', className }: LoadingIndicatorProps) {
  const labelText = progress === undefined ? label : `${label} ${progress.loadedCount} of ${progress.totalCount}`
  const percentage = progress === undefined || progress.totalCount === 0 ? 0 : Math.round((progress.loadedCount / progress.totalCount) * 100)
  return (
    <div className={cn(layout === 'block' ? 'space-y-3' : 'space-y-1.5', className)}>
      <div role={progress === undefined ? 'status' : undefined} className="flex items-center gap-2 text-sm text-muted-foreground">
        {progress === undefined && <Loader2 aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />}
        <span>{labelText}</span>
      </div>
      {progress !== undefined && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={progress.totalCount}
          aria-valuenow={progress.loadedCount}
          aria-valuetext={labelText}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary motion-safe:transition-[width]" style={{ width: `${percentage}%` }} />
        </div>
      )}
      {skeletonRowCount > 0 && (
        <ul aria-hidden="true" className="space-y-3">
          {Array.from({ length: skeletonRowCount }, (_, position) => (
            <li key={position} className="h-16 rounded-lg border border-border bg-muted/50 motion-safe:animate-pulse" />
          ))}
        </ul>
      )}
    </div>
  )
}
