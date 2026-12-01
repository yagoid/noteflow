// Preloaded (node -r) into a REAL `noteflow` process by cliProcesses.test.ts: every request
// goes to the simulated remote of the test, on this machine. Nothing else can be reached.
const http = require('node:http')
const https = require('node:https')

const port = Number(process.env.NF_TEST_REMOTE_PORT)
const who = process.env.NF_TEST_WHO || ''
https.request = (opts, cb) => http.request({
  host: '127.0.0.1', port, method: opts.method, path: `/github${opts.path}`,
  headers: { ...opts.headers, host: `127.0.0.1:${port}`, 'x-test-who': who },
}, cb)
https.get = () => { throw new Error('no network in tests') }
const realFetch = globalThis.fetch
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url))
  return realFetch(`http://127.0.0.1:${port}/cloud${u.pathname}${u.search}`, { ...init, headers: { ...init.headers, 'x-test-who': who } })
}
