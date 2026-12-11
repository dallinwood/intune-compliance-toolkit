import type { GenerateOutput } from '../../logic/generate/platforms'
import { upstreamRuleId } from '../../logic/ruleDisplay'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RuleDetailPanel } from '../rules/RuleDetailPanel'
import { RuleNoteList } from './RuleNoteIcon'
import { OUTPUT_MARKERS, includeChoicesOf, isInDownload, outputsInDownload, platformsInDownload } from './reviewRuleOutputs'
import type { ReviewRuleView } from './ScopeGroupPanel'

export interface ReviewRuleWindowProps {
  // The rule to show; the window is closed when undefined.
  rule: ReviewRuleView | undefined
  outputs: readonly GenerateOutput[]
  onSetValues: (() => void) | undefined
  onClose: () => void
}

function outputsSummary(rule: ReviewRuleView, outputs: readonly GenerateOutput[]): string {
  if (!isInDownload(rule)) {
    // The note above already gives the reason a rule with an include choice is left out.
    const hasIncludeChoice = includeChoicesOf(rule).length > 0
    return rule.leftOutReasons.length > 0 && !hasIncludeChoice ? rule.leftOutReasons.join(' ') : 'Left out of the download.'
  }
  const ruleOutputs = outputsInDownload(rule)
  const names = outputs.filter((output) => ruleOutputs.includes(output)).map((output) => OUTPUT_MARKERS[output].label)
  return `Goes into: ${names.join(', ')}.`
}

// A large in-page window, full screen on phones, so a rule's scripts stay readable; only the body scrolls.
export function ReviewRuleWindow({ rule, outputs, onSetValues, onClose }: ReviewRuleWindowProps) {
  return (
    <Dialog open={rule !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="h-dvh max-h-dvh w-dvw max-w-none rounded-none sm:h-auto sm:max-h-[85vh] sm:w-[90vw] sm:max-w-6xl sm:rounded-lg">
        {rule?.ruleRef !== undefined && (
          <>
            <DialogHeader>
              <div className="min-w-0 flex-1">
                <DialogTitle className="break-words">{rule.title}</DialogTitle>
                <p className="text-xs break-words text-muted-foreground">{upstreamRuleId(rule.scopedRule.ruleId)}</p>
              </div>
            </DialogHeader>
            <DialogDescription className="sr-only">Review notes and details for this rule.</DialogDescription>
            <div className="overflow-y-auto">
              <section aria-labelledby="review-notes-heading" className="space-y-3 px-4 py-3">
                <h3 id="review-notes-heading" className="text-sm font-semibold text-foreground">
                  Review notes
                </h3>
                {rule.notes.length === 0 && <p className="text-sm text-muted-foreground">No notes on this rule.</p>}
                <RuleNoteList notes={rule.notes} onSetValues={onSetValues} includeChoices={includeChoicesOf(rule)} />
                <p className="text-sm break-words text-foreground">{outputsSummary(rule, outputs)}</p>
                {rule.platformPills.length > 0 && isInDownload(rule) && (
                  <p data-testid="generated-for" className="text-sm break-words text-foreground">{`Generated for: ${platformsInDownload(rule).join(', ')}.`}</p>
                )}
              </section>
              <RuleDetailPanel ruleRef={rule.ruleRef} nested />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
