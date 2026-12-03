import {
  DIAGNOSTIC_KEYS,
  DIAGNOSTIC_MESSAGE,
  diagnosticRequest,
  diagnosticStorage,
  errorText,
  probeDiagnosticStorage,
  summarizeDiagnosticStorage,
} from './diagnostics.js'
import { exportJsonFile } from './json-export.js'

const output = document.querySelector('#trace')
const status = document.querySelector('#status')
const run = /** @type {HTMLButtonElement} */ (document.querySelector('#run'))
const copy = document.querySelector('#copy')
const download = document.querySelector('#download')
const version = chrome.runtime.getManifest().version
const report = {
  schemaVersion: 1,
  version,
  capturedAt: new Date().toISOString(),
  userAgent: navigator.userAgent,
  capabilities: {
    storage: Boolean(chrome.storage?.local),
    messaging: Boolean(chrome.runtime?.sendMessage),
    sessionStorage: Boolean(chrome.storage?.session),
  },
  baseline: null,
  checks: [],
}
function render() {
  output.textContent = JSON.stringify(report, null, 2)
}
async function check(name, task) {
  try {
    const result = await task()
    report.checks.push({ name, success: true, ...(result && { result }) })
  } catch (error) {
    report.checks.push({ name, success: false, error: errorText(error) })
  }
  render()
}
// Capture existing evidence before sending any message that could wake the worker
const baseline = check('Read existing storage', async () => {
  const stored = await diagnosticStorage('get', null)
  report.baseline = {
    ...summarizeDiagnosticStorage(stored),
    // Only diagnostic records produced by this implementation, never arbitrary storage
    history: Object.fromEntries(
      DIAGNOSTIC_KEYS.map((key) => [
        key,
        Array.isArray(stored[key])
          ? stored[key].slice(-30).map(({ time, version, stage, error }) => ({
              time: String(time).slice(0, 40),
              version: String(version).slice(0, 30),
              stage: String(stage).slice(0, 80),
              ...(error && { error: errorText(error) }),
            }))
          : [],
      ]),
    ),
  }
})
run.addEventListener('click', async () => {
  run.disabled = true
  status.textContent = 'Running checks… Background timeouts can take several seconds.'
  try {
    await baseline
    report.checks = report.checks.slice(0, 1)
    await check('Page storage: ordinary object', () => probeDiagnosticStorage())
    await check('Page storage: prototype-less object', () => probeDiagnosticStorage(true))
    await check('Background ping', () =>
      diagnosticRequest({ type: DIAGNOSTIC_MESSAGE, operation: 'ping' }),
    )
    await check('Background storage', () =>
      diagnosticRequest({ type: DIAGNOSTIC_MESSAGE, operation: 'storage' }),
    )
    await check('Background settings write queue (isolated data)', () =>
      diagnosticRequest({ type: DIAGNOSTIC_MESSAGE, operation: 'settings-queue' }),
    )
    status.textContent =
      'Checks complete. Review the report, then copy or export it. A timeout does not prove the worker never ran.'
  } finally {
    run.disabled = false
  }
})
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(output.textContent)
    status.textContent = 'Copied'
  } catch (error) {
    status.textContent = `Could not copy: ${errorText(error)}. Select and copy the report text instead.`
  }
})
download.addEventListener('click', async () => {
  try {
    await exportJsonFile(
      output.textContent,
      `extension-v${version}-diagnostics.json`,
      /iPhone|iPad/.test(navigator.userAgent) ||
        (navigator.platform == 'MacIntel' && navigator.maxTouchPoints > 1),
    )
  } catch (error) {
    if (error.name != 'AbortError') status.textContent = `Could not export: ${errorText(error)}`
  }
})
render()
