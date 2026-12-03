import { beforeEach, expect, test, vi } from 'vitest'

import { createChromeMock } from './helpers/chrome.js'

let browser
let elements
async function load() {
  vi.resetModules()
  browser = createChromeMock({
    storage: {
      settings: { customCss: 'PRIVATE-CSS' },
      token: 'PRIVATE-TOKEN',
      optionsDiagnostics: [
        {
          time: 'before',
          version: '4.99.7',
          stage: 'settings-save-failed',
          error: 'No acknowledgement',
        },
      ],
    },
  })
  browser.chrome.runtime.getManifest = () => ({ version: '4.99.7' })
  elements = Object.fromEntries(
    ['trace', 'status', 'run', 'copy', 'download'].map((id) => [
      id,
      {
        textContent: '',
        disabled: false,
        listeners: {},
        addEventListener(event, handler) {
          this.listeners[event] = handler
        },
      },
    ]),
  )
  vi.stubGlobal('chrome', browser.chrome)
  vi.stubGlobal('navigator', {
    userAgent: 'Test Safari',
    platform: 'MacIntel',
    clipboard: { writeText: vi.fn(async () => {}) },
  })
  vi.stubGlobal('document', { querySelector: (selector) => elements[selector.slice(1)] })
  await import('../diagnostics-page.js')
  await vi.waitFor(() => expect(JSON.parse(elements.trace.textContent).baseline).not.toBeNull())
}
beforeEach(load)

test('opening the page captures prior evidence without waking the worker or exposing settings', async () => {
  expect(browser.chrome.runtime.sendMessage).not.toHaveBeenCalled()
  const report = JSON.parse(elements.trace.textContent)
  expect(report.baseline.history.optionsDiagnostics[0].stage).toBe('settings-save-failed')
  expect(elements.trace.textContent).not.toContain('PRIVATE-')
})

test('failed background checks leave a copyable report and real settings intact', async () => {
  const before = structuredClone(browser.storage)
  await elements.run.listeners.click()
  const report = JSON.parse(elements.trace.textContent)
  expect(report.checks.filter((check) => check.success)).toHaveLength(3)
  expect(report.checks.filter((check) => !check.success)).toHaveLength(3)
  expect(elements.run.disabled).toBe(false)
  expect(browser.storage).toEqual(before)
  await elements.copy.listeners.click()
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(elements.trace.textContent)
  expect(elements.trace.textContent).not.toContain('PRIVATE-')
})
