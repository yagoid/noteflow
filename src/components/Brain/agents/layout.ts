// The two sizes of the agents view's narrow layout (SPEC § 2 "Ancho estrecho"),
// shared by BrainView (which decides it and moves the brain into the band) and
// the view (its CSS reads the band as `--av-band`).

/** Below this width of the brain's area (px) the view goes narrow: one column under a band of brain. */
export const AGENTS_NARROW_PX = 820

/** The height of the band of brain on top in the narrow layout (px). */
export const AGENTS_BAND_PX = 250
