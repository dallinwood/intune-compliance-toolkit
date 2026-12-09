import { groupKeyParts } from './scope'

export interface BreakdownRow {
  groupKey: string
  benchmark: string | null
  count: number
}

export interface FrameworkSection {
  framework: string
  rows: BreakdownRow[]
}

export function groupBreakdownRowsByFramework(groups: readonly { groupKey: string; count: number }[]): FrameworkSection[] {
  const sectionByFramework = new Map<string, FrameworkSection>()
  for (const group of groups) {
    const { framework, benchmark } = groupKeyParts(group.groupKey)
    const section = sectionByFramework.get(framework) ?? { framework, rows: [] }
    section.rows.push({ groupKey: group.groupKey, benchmark, count: group.count })
    sectionByFramework.set(framework, section)
  }
  return [...sectionByFramework.values()]
}
