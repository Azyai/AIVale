/** The server binds the initial document and all same-origin APIs to this site. */
export function documentSiteId(): number | undefined {
  if (typeof document === 'undefined') return undefined
  const raw = document.querySelector<HTMLMetaElement>(
    'meta[name="site-id"]'
  )?.content
  if (raw === undefined || !/^(0|[1-9]\d*)$/.test(raw)) return undefined
  const id = Number(raw)
  return Number.isSafeInteger(id) && id >= 0 ? id : undefined
}
