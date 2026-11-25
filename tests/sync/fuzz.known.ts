// Seeds of the short fuzz and the violations the CURRENT code (main 9f720d3)
// produces on each (`inv/kind` signatures, sorted). They are known failures, not
// the wanted behaviour: when a fix removes one, fuzz.test.ts fails until its
// entry here is emptied. Regenerate with SYNC_FUZZ_PIN=<seeds> (see fuzz.test.ts).
export const KNOWN: Record<number, { github: string[]; cloud: string[] }> = {
  1: { github: ['falseConflict/markers-by-app', 'inv4/duplicated-line', 'inv5/resurrected'], cloud: ['falseConflict/markers-by-app', 'inv4/duplicated-line', 'inv5/resurrected'] },
  4: { github: [], cloud: [] },
  6: { github: ['falseConflict/markers-by-cli'], cloud: [] },
  9: { github: ['content/lost-change', 'falseConflict/copy-by-phone-model', 'inv4/duplicated-line'], cloud: ['falseConflict/markers-by-phone-model', 'inv4/duplicated-line'] },
  13: { github: ['falseConflict/markers-by-app'], cloud: ['falseConflict/markers-by-app'] },
  15: { github: ['falseConflict/copy-by-phone-model', 'inv1/lost-line'], cloud: ['falseConflict/markers-by-phone-model'] },
}
