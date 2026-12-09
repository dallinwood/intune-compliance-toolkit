import { Button } from '@/components/ui/button'
import { formatCount } from '../../lib/format'
import { useSelectionStore } from '../../state/selectionStore'

export function SelectionToolbar({
  selectedCount,
}: {
  // Enabled selections whose rule is in the loaded library.
  selectedCount: number
}) {
  const clearAll = useSelectionStore((store) => store.clearAll)

  return (
    <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
      <span className="font-medium text-foreground/90">{formatCount(selectedCount)} selected</span>
      {selectedCount > 0 && (
        <Button type="button" variant="link" size="xs" onClick={clearAll}>
          Clear selection
        </Button>
      )}
    </div>
  )
}
