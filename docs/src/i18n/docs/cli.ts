// Entry point for the /cli page dictionary (mirrors src/i18n/index.ts).
import { cliEn } from './cli.en';
import { cliEs } from './cli.es';
import type { Lang } from '../types';
import { CLI_VERSION } from '../../lib/cliVersion';

export type { CliContent } from './cli.en';

// The dicts write the CLI version as `%CLI_VERSION%`; it is filled in here, at
// build time, from `CLI_VERSION` in cli/noteflow.js (see src/lib/cliVersion.ts).
const withVersion = <T>(dict: T): T =>
  JSON.parse(JSON.stringify(dict).replaceAll('%CLI_VERSION%', CLI_VERSION)) as T;

const cliEnBuilt = withVersion(cliEn);
const cliEsBuilt = withVersion(cliEs);

export function getCliContent(lang: Lang) {
  return lang === 'es' ? cliEsBuilt : cliEnBuilt;
}
