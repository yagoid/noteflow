import type { CSSProperties } from 'react'
import { colorChannels } from '../../../lib/tagColors'
import { useGroupsStore } from '../../../stores/groupsStore'
import type { GroupColor } from '../../../types'

// The colour of a project in the agents view: its group's, as the brain draws its node.

/** The colour of a project: its group's, as the brain draws its node; ungrouped, the text's. */
export function useProjectColor(groupId: string | undefined): GroupColor {
  return useGroupsStore((s) => (groupId ? s.groups.find((g) => g.id === groupId)?.color : undefined)) ?? '--text'
}

/** The CSS of a project's colour: `--gc` holds its channels, for `rgb(var(--gc) / a)`. */
export function projectColorStyle(color: GroupColor): CSSProperties {
  return { '--gc': colorChannels(color) } as CSSProperties
}
