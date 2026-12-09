import type { ValueLabelKind } from '../../logic/generate/valueStep'

export const LABEL_KIND_CLASS: Record<ValueLabelKind, string> = {
  default: 'bg-success text-success-foreground',
  preset: 'bg-primary/15 text-foreground ring-1 ring-primary/50',
  custom: 'border border-border bg-muted text-foreground',
}
