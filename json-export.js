/**
 * @param {string} json
 * @param {string} filename
 * @param {boolean} [ios]
 * @param {Document} [document]
 */
export async function exportJsonFile(json, filename, ios = false, document = globalThis.document) {
  const blob = new Blob([json], { type: 'application/json' })
  if (ios) {
    const file = new File([blob], filename, { type: 'application/json' })
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename })
    } else {
      window.open(`data:application/json;charset=utf-8,${encodeURIComponent(json)}`)
    }
    return
  }
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.download = filename
    anchor.href = url
    anchor.click()
  } finally {
    if (typeof requestIdleCallback == 'function')
      requestIdleCallback(() => URL.revokeObjectURL(url))
    else setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
