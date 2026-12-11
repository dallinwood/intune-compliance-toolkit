import type { Ref } from 'react'
import { RotateCcw } from 'lucide-react'
import { odvSubstitutionMode } from '../../logic/odv'
import type { OdvValues, RuleRef } from '../../logic/selectionEntry'
import { useSelectionStore } from '../../state/selectionStore'
import { usePlatformOfRule } from '../../state/usePlatformOfRule'
import type { Rule } from '../../types/library'
import { Button } from '@/components/ui/button'
import { OrgDefinedValueInput } from '../rules/OrgDefinedValueInput'

const NO_STORED_VALUES: OdvValues = {}

function useStoredValues(ruleId: string): OdvValues {
  return useSelectionStore((store) => store.selections[ruleId]?.odvValues ?? NO_STORED_VALUES)
}

export interface OdvFieldsProps {
  ruleRef: RuleRef
  rule: Rule
  highlightedBenchmarkLabels: ReadonlySet<string>
  containerRef?: Ref<HTMLDivElement>
}

// One input per organisation value of the rule, saved straight to the selection store.
export function OdvFields({ ruleRef, rule, highlightedBenchmarkLabels, containerRef }: OdvFieldsProps) {
  const storedValues = useStoredValues(rule.id)
  const setOdvValue = useSelectionStore((store) => store.setOdvValue)
  const clearOdvValue = useSelectionStore((store) => store.clearOdvValue)
  const platformOfRule = usePlatformOfRule()
  return (
    <div ref={containerRef} className="space-y-4">
      {rule.odvs.map((odv) => (
        <OrgDefinedValueInput
          key={odv.name}
          ruleId={rule.id}
          odvName={odv.name}
          odv={odv}
          mode={odvSubstitutionMode(rule, odv, platformOfRule(rule.id))}
          storedValue={Object.hasOwn(storedValues, odv.name) ? storedValues[odv.name] : null}
          onCommit={(value) => setOdvValue(ruleRef, odv.name, value)}
          onClear={() => clearOdvValue(ruleRef, odv.name)}
          highlightedBenchmarkLabels={highlightedBenchmarkLabels}
        />
      ))}
    </div>
  )
}

// Shown only while the rule has a stored value, since there is nothing to revert otherwise.
export function RevertValueButton({ ruleRef, rule }: { ruleRef: RuleRef; rule: Rule }) {
  const storedValues = useStoredValues(rule.id)
  const clearOdvValue = useSelectionStore((store) => store.clearOdvValue)
  const hasStoredValue = rule.odvs.some((odv) => Object.hasOwn(storedValues, odv.name))
  if (!hasStoredValue) return null
  return (
    <Button
      type="button"
      size="icon-xs"
      variant="ghost"
      aria-label="Revert to default"
      title="Revert to default"
      onClick={() => rule.odvs.forEach((odv) => clearOdvValue(ruleRef, odv.name))}
    >
      <RotateCcw aria-hidden="true" />
    </Button>
  )
}
