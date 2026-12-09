// Seeds of the short fuzz and the violations the CURRENT code produces on each
// (`inv/kind` signatures, sorted). They are known failures, not the wanted
// behaviour: when a fix removes one, fuzz.test.ts fails until its entry here is
// emptied. Regenerate with SYNC_FUZZ_PIN=<seeds> (see fuzz.test.ts).
// Classic scenarios with today's phone (the new engine, harness/mobileNew.ts). Seeds 9 and 15 were what the OLD
// phone did on its own after the item merge (electron/sectionMerge.ts): a line lost or twice, a conflict copy or marks.
export const KNOWN: Record<number, { github: string[]; cloud: string[] }> = {
  1: { github: [], cloud: [] },
  4: { github: [], cloud: [] },
  6: { github: [], cloud: [] },
  9: { github: [], cloud: [] },
  13: { github: [], cloud: [] },
  15: { github: [], cloud: [] },
}

// Full scenarios (harness/full.ts): '<phone> <seed>' → the same. 'none': no phone; 'new': the phone with
// the new engine (harness/mobileNew.ts). 61184: a row another device added to a table is lost on GitHub once the
// CLI of the other computer has written that section (inferred: the app and the CLI of that computer merge from
// different bases — stage 7). Clean since stage 7 (one base per disk).
export const KNOWN_FULL: Record<string, { github: string[]; cloud: string[] }> = {
  'none 61000': { github: [], cloud: [] },
  'none 61001': { github: [], cloud: [] },
  'none 61002': { github: [], cloud: [] },
  'none 61184': { github: [], cloud: [] },
  'new 61003': { github: [], cloud: [] },
  'new 61005': { github: [], cloud: [] },
}
