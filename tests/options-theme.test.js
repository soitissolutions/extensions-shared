import { expect, test } from 'vitest'

import { detectBrowser, resolveOptionsStyle } from '../options-theme.js'

test.each([
  ['Mozilla/5.0 Firefox/162.0', 'firefox'],
  ['Mozilla/5.0 Chrome/150.0 Safari/537.36 Edg/150.0', 'edge'],
  ['Mozilla/5.0 Chrome/150.0 Safari/537.36', 'chrome'],
  ['Mozilla/5.0 Macintosh Version/26.0 Safari/605.1.15', 'mac'],
  ['Mozilla/5.0 iPhone Version/26.0 Mobile Safari/604.1', 'ios'],
  ['Mozilla/5.0 iPad Version/26.0 Mobile Safari/604.1', 'ios'],
])('detects the browser independently of its options style: %s', (ua, expected) => {
  const browser = detectBrowser(ua)
  expect(browser).toBe(expected)
  expect(resolveOptionsStyle('automatic', browser)).toBe(expected)
})

test.each(['firefox', 'firefox-proton', 'chrome', 'edge', 'mac', 'ios', 'legacy'])(
  'respects an explicit %s style on every browser',
  (selected) => {
    for (const fallback of ['firefox', 'chrome', 'edge', 'mac', 'ios']) {
      expect(resolveOptionsStyle(selected, fallback)).toBe(selected)
    }
  },
)

test.each(['automatic', 'unknown', ''])('uses the browser default for %s', (selected) => {
  expect(resolveOptionsStyle(selected, 'firefox')).toBe('firefox')
  expect(resolveOptionsStyle(selected, 'edge')).toBe('edge')
})
