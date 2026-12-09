import type { CoveringChip } from '../../logic/generate/coveringChips'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'

const CHIP_CLASS_NAME = 'rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary'

// A chip that lists what it includes opens a popover on hover, click, or focus plus Enter.
export function CoveringChips({ chips }: { chips: readonly CoveringChip[] }) {
  return (
    <>
      {chips.map((chip) =>
        chip.includes.length === 0 ? (
          <span key={chip.key} data-testid="covering-chip" className={CHIP_CLASS_NAME}>
            {chip.label}
          </span>
        ) : (
          <Popover key={chip.key}>
            <PopoverTrigger
              openOnHover
              delay={150}
              data-testid="covering-chip"
              className={`${CHIP_CLASS_NAME} cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-focus-ring`}
            >
              {chip.label}
            </PopoverTrigger>
            <PopoverContent align="start" data-testid="covering-popover" aria-label={`${chip.label} includes`} className="w-72 space-y-2 p-3">
              <PopoverTitle className="text-sm">{`Included from ${chip.label}`}</PopoverTitle>
              <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
                {chip.includes.map((included) => (
                  <li key={included} className="break-words">
                    {included}
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        ),
      )}
    </>
  )
}
