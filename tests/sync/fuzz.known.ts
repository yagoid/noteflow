// Seeds of the short fuzz and the violations the CURRENT code produces on each
// (`inv/kind` signatures, sorted). They are known failures, not the wanted
// behaviour: when a fix removes one, fuzz.test.ts fails until its entry here is
// emptied. Regenerate with SYNC_FUZZ_PIN=<seeds> (see fuzz.test.ts).
// Left after the item merge (electron/sectionMerge.ts): what the phone does on its own.
export const KNOWN: Record<number, { github: string[]; cloud: string[] }> = {
  1: { github: [], cloud: [] },
  4: { github: [], cloud: [] },
  6: { github: [], cloud: [] },
  9: { github: ['content/lost-change', 'falseConflict/copy-by-phone-model'], cloud: ['falseConflict/markers-by-phone-model', 'inv4/duplicated-line'] },
  13: { github: [], cloud: [] },
  15: { github: ['falseConflict/copy-by-phone-model', 'inv1/lost-line'], cloud: ['falseConflict/markers-by-phone-model'] },
}

// Full scenarios (harness/full.ts): '<phone> <seed>' → the same. 'none': no phone; 'new': the phone with
// the new engine (harness/mobileNew.ts). 60214: the app's pull of a folder whose section was deleted on
// GitHub while it had a change of its own writes the remote folder over an edit the CLI of this computer
// had not uploaded yet (one base per process: stage 7).
export const KNOWN_FULL: Record<string, { github: string[]; cloud: string[] }> = {
  'none 60000': { github: [], cloud: [] },
  'none 60001': { github: [], cloud: [] },
  'none 60002': { github: [], cloud: [] },
  'none 60214': { github: ['inv1/lost-text'], cloud: [] },
  'new 60006': { github: [], cloud: [] },
  'new 60094': { github: [], cloud: [] },
}
