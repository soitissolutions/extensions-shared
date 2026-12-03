import { beforeEach, expect, test, vi } from 'vitest'

import { createChromeMock } from './helpers/chrome.js'

let browser
beforeEach(() => {
  vi.resetModules()
  browser = createChromeMock({ storage: { settings: { privateValue: 'secret' }, token: 'secret' } })
  browser.chrome.runtime.getManifest = () => ({ version: '4.99.5' })
  vi.stubGlobal('chrome', browser.chrome)
})

test('ordinary and prototype-less probes preserve settings and remove scratch data', async () => {
  const { probeDiagnosticStorage } = await import('../diagnostics.js')
  await probeDiagnosticStorage()
  await probeDiagnosticStorage(true)
  expect(browser.storage).toEqual({ settings: { privateValue: 'secret' }, token: 'secret' })
  expect(Object.getPrototypeOf(browser.chrome.storage.local.set.mock.calls[1][0])).toBeNull()
})

test.each([false, true])(
  'storage can reorder object keys (prototype-less: %s)',
  async (nullPrototype) => {
    const { probeDiagnosticStorage } = await import('../diagnostics.js')
    browser.chrome.storage.local.get.mockImplementationOnce((key, callback) => {
      const value = browser.storage[key]
      callback({ [key]: { list: value.list, nested: value.nested } })
    })
    await expect(probeDiagnosticStorage(nullPrototype)).resolves.toBeUndefined()
    expect(Object.keys(browser.storage)).toEqual(['settings', 'token'])
  },
)

test('failed readback still removes probe data', async () => {
  const { probeDiagnosticStorage } = await import('../diagnostics.js')
  browser.chrome.storage.local.get.mockImplementationOnce((_keys, callback) => callback({}))
  await expect(probeDiagnosticStorage()).rejects.toThrow('readback mismatch')
  expect(Object.keys(browser.storage)).toEqual(['settings', 'token'])
})

test('diagnostic histories are bounded, serialised and omit payloads', async () => {
  const { recordDiagnostic } = await import('../diagnostics.js')
  await Promise.all(Array.from({ length: 40 }, (_, i) => recordDiagnostic('options', `stage-${i}`)))
  expect(browser.storage.optionsDiagnostics).toHaveLength(30)
  expect(browser.storage.optionsDiagnostics[0].stage).toBe('stage-10')
  expect(browser.storage.optionsDiagnostics[29].stage).toBe('stage-39')
  expect(JSON.stringify(browser.storage.optionsDiagnostics)).not.toContain('secret')
})

test('diagnostic storage failure does not reject or recurse', async () => {
  const { recordDiagnostic } = await import('../diagnostics.js')
  browser.chrome.storage.local.get.mockImplementationOnce(() => {
    throw new Error('storage unavailable')
  })
  await expect(recordDiagnostic('options', 'failure')).resolves.toBeUndefined()
  expect(browser.chrome.storage.local.get).toHaveBeenCalledTimes(1)
})

test('summaries exclude credentials, keys and user settings values', async () => {
  const { summarizeDiagnosticStorage } = await import('../diagnostics.js')
  expect(summarizeDiagnosticStorage(browser.storage)).toEqual({
    topLevelKeyCount: 2,
    settingsType: 'object',
    settingsCount: 1,
    migrationPending: false,
    legacyKeysPresent: false,
  })
})

test('missing background response times out and late callbacks consume lastError safely', async () => {
  vi.useFakeTimers()
  try {
    const { diagnosticRequest } = await import('../diagnostics.js')
    let callback
    browser.chrome.runtime.sendMessage.mockImplementationOnce((_message, response) => {
      callback = response
    })
    const request = diagnosticRequest({ type: 'probe' }, 100)
    const assertion = expect(request).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(100)
    await assertion
    expect(() => callback({ ok: true })).not.toThrow()
  } finally {
    vi.useRealTimers()
  }
})

test('background settings-queue probe never edits user settings, sync state or network', async () => {
  const { initSettingsSync } = await import('../settings-background.js')
  const { diagnosticRequest, DIAGNOSTIC_MESSAGE } = await import('../diagnostics.js')
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  initSettingsSync({ proEnabled: false })
  await expect(
    diagnosticRequest({ type: DIAGNOSTIC_MESSAGE, operation: 'settings-queue' }),
  ).resolves.toEqual({ ok: true })
  expect(browser.storage).toEqual({ settings: { privateValue: 'secret' }, token: 'secret' })
  expect(fetch).not.toHaveBeenCalled()
})

test('unresponsive storage times out instead of hanging the diagnostics page', async () => {
  vi.useFakeTimers()
  try {
    const { diagnosticStorage } = await import('../diagnostics.js')
    browser.chrome.storage.local.get.mockImplementationOnce(() => {})
    const assertion = expect(diagnosticStorage('get', null)).rejects.toThrow(
      'Storage get timed out',
    )
    await vi.advanceTimersByTimeAsync(5000)
    await assertion
  } finally {
    vi.useRealTimers()
  }
})
