export const DIAGNOSTIC_KEYS = ['optionsDiagnostics', 'backgroundDiagnostics']
export const DIAGNOSTIC_MESSAGE = 'EXTENSION_DIAGNOSTICS'
const queues = new Map()

/**
 * @param {unknown} error
 */
export function errorText(error) {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  return text
    .replace(/https?:\/\/[^\s]+/g, '[URL]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .slice(0, 500)
}

/**
 * @param {'get'|'set'|'remove'} method
 * @param {any} value
 */
export function diagnosticStorage(method, value) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Storage ${method} timed out`)), 5000)
    const area = /** @type {any} */ (chrome.storage.local)
    try {
      area[method](value, (result) => {
        clearTimeout(timeout)
        const error = chrome.runtime.lastError
        if (error) reject(new Error(error.message))
        else resolve(result)
      })
    } catch (error) {
      clearTimeout(timeout)
      reject(error)
    }
  })
}

/**
 * @param {'options'|'background'} source
 * @param {string} stage
 * @param {unknown} [error]
 */
export function recordDiagnostic(source, stage, error) {
  const key = `${source}Diagnostics`
  const entry = {
    time: new Date().toISOString(),
    version: chrome.runtime.getManifest().version,
    stage,
    ...(error !== undefined ? { error: errorText(error) } : {}),
  }
  const task = (queues.get(key) || Promise.resolve())
    .then(async () => {
      const stored = await diagnosticStorage('get', key)
      const entries = Array.isArray(stored[key]) ? stored[key] : []
      await diagnosticStorage('set', { [key]: [...entries.slice(-29), entry] })
    })
    .catch(() => {})
  queues.set(key, task)
  return task
}

/**
 * @param {'options'|'background'} source
 * @param {any} target
 */
export function captureDiagnosticErrors(source, target) {
  target.addEventListener?.('error', (event) => {
    void recordDiagnostic(source, 'uncaught-error', event.error || event.message)
  })
  target.addEventListener?.('unhandledrejection', (event) => {
    void recordDiagnostic(source, 'unhandled-rejection', event.reason)
  })
}

/**
 * A timeout reports uncertainty, not cancellation of background work
 * @param {any} message
 * @param {number} [timeoutMs]
 */
export function diagnosticRequest(message, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Background response timed out')), timeoutMs)
    try {
      chrome.runtime.sendMessage(message, (response) => {
        clearTimeout(timeout)
        const error = chrome.runtime.lastError
        if (error) reject(new Error(error.message))
        else if (!response) reject(new Error('No background acknowledgement'))
        else if (response.error) reject(new Error(response.error))
        else resolve(response)
      })
    } catch (error) {
      clearTimeout(timeout)
      reject(error)
    }
  })
}

/**
 * Uses only a fresh top-level scratch key; never user settings or sync state
 * @param {boolean} [nullPrototype]
 */
export async function probeDiagnosticStorage(nullPrototype = false) {
  const key = `diagnosticProbe-${crypto.randomUUID()}`
  const value = { nested: { test: true }, list: [1, false, 'probe'] }
  const payload = nullPrototype
    ? Object.assign(Object.create(null), { [key]: value })
    : { [key]: value }
  try {
    await diagnosticStorage('set', payload)
    const read = await diagnosticStorage('get', key)
    // Storage may reorder object properties. Compare JSON values, not insertion order
    const canonical = (data) =>
      JSON.stringify(data, (_key, item) =>
        item && typeof item == 'object' && !Array.isArray(item)
          ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
          : item,
      )
    if (canonical(read[key]) !== canonical(value)) throw new Error('Storage readback mismatch')
  } finally {
    await diagnosticStorage('remove', key)
  }
}

/**
 * Deliberately excludes stored values, key names, credentials and user content
 * @param {Record<string, any>} stored
 */
export function summarizeDiagnosticStorage(stored) {
  const settings = stored.settings
  return {
    topLevelKeyCount: Object.keys(stored).length,
    settingsType: settings === null ? 'null' : Array.isArray(settings) ? 'array' : typeof settings,
    settingsCount: settings && typeof settings === 'object' ? Object.keys(settings).length : 0,
    migrationPending: Boolean(stored.pendingStorageMigration),
    legacyKeysPresent: Object.hasOwn(stored, 'version') || Object.hasOwn(stored, 'replaceLogo'),
  }
}
