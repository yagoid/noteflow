// The one script of /oauth/consent: logic.js and page.js in a single inline text, which the page's
// CSP allows by its hash. Both are plain JavaScript, so joining them needs no bundler.
import logic from './logic.js?raw';
import page from './page.js?raw';

function inlineScript(): string {
  // The browser hashes the script after turning CRLF into LF.
  const [first, second] = [logic, page].map((source) => source.replace(/\r\n/g, '\n'));
  const script = `(() => {\n${first.replace(/^export /gm, '')}\n${second.replace(/^import [^;]*;\n/gm, '')}})();\n`;
  if (/^(import|export) /m.test(script) || /<\/script/i.test(script)) {
    throw new Error('docs: src/oauth/*.js cannot be inlined as they are (see src/oauth/script.ts)');
  }
  return script;
}

export const consentScript = inlineScript();
