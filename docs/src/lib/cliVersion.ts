// Version of the NoteFlow CLI, read at build time from `CLI_VERSION` in
// ../cli/noteflow.js (the repo's CLI script, single source of truth) so the
// /cli page never lags behind a CLI release. Vite inlines the file as a string
// (`?raw`); only the version string ends up in the generated HTML.
import cliSource from '../../../cli/noteflow.js?raw';

const match = cliSource.match(/^const CLI_VERSION = ['"](\d+\.\d+\.\d+)['"]/m);
if (!match) {
  // Fail the build loudly rather than publish a page without a version.
  throw new Error('docs: could not find `const CLI_VERSION = \'x.y.z\'` in cli/noteflow.js');
}

/** e.g. "2.31.0" */
export const CLI_VERSION: string = match[1];
