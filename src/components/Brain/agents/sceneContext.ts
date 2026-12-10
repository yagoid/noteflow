import { createContext, useContext, type RefObject } from 'react'
import type { BrainSceneHandle } from '../brainSceneHandle'

// The brain's handle (brainSceneHandle.ts) for the pieces of the agents view:
// BrainView owns the ref, the 3D scene or the 2D canvas fills it while mounted.
// Read when it is needed — a ripple on a note, the position of its node — never
// to render.

const NO_SCENE: RefObject<BrainSceneHandle | null> = { current: null }

export const AgentsSceneContext = createContext<RefObject<BrainSceneHandle | null>>(NO_SCENE)

/** The ref to the brain's handle (its `current` may be null: no brain mounted). */
export function useAgentsScene(): RefObject<BrainSceneHandle | null> {
  return useContext(AgentsSceneContext)
}
