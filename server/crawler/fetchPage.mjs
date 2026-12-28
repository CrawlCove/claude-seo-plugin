const MAX_REDIRECT_HOPS = 20

/**
 * Node's fetch sends `accept-language: *` when nothing is set, and some sites
 * cannot read it: rhs.org.uk answered 404 on every page, mozilla.org a redirect.
 * Search engines send no such header. fetch cannot leave it out, but it can be empty.
 */
export const NO_LANGUAGE = ''

/**
 * What bytes 0x80 to 0x9F mean in windows-1252. Some Node versions (20 among
 * them) decode that label as plain Latin-1, which turns curly quotes and the
 * euro sign into invisible control characters.
 */
const WINDOWS_1252 =
  '\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f' +
  '\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178'

/**
 * A page's bytes as text, in the encoding the page is written in. `res.text()`
 * always reads UTF-8, so a Shift_JIS or ISO-8859-1 page came out with broken
 * characters in its title and description. Looked for the way a browser does:
 * byte order mark, Content-Type header, then a meta tag near the top. A page
 * that names nothing and is not valid UTF-8 is read as windows-1252.
 */
export function decodeHtml(bytes, contentType) {
  const bom =
    bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null
  const top = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4096))
  const named =
    /charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(contentType ?? '')?.[1] ??
    /<meta\b[^>]*?\bcharset\s*=\s*["']?\s*([\w.:-]+)/i.exec(top)?.[1]
  if (bom === null) {
    // Plenty of sites still say ISO-8859-1 in a header and send UTF-8.
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (!/^iso-2022-/i.test(named ?? '')) return text
    } catch {
      // Not UTF-8: use the name the page gives.
    }
  }
  try {
    const decoder = new TextDecoder(bom ?? named ?? 'windows-1252')
    const text = decoder.decode(bytes)
    return decoder.encoding === 'windows-1252' ? text.replace(/[\x80-\x9f]/g, (c) => WINDOWS_1252[c.charCodeAt(0) - 0x80]) : text
  } catch {
    return new TextDecoder('utf-8').decode(bytes) // a name nobody knows
  }
}

/**
 * Fetch a URL, following redirects manually so the hop count is observable
 * (the fetch spec's automatic redirect following discards it). Stops and
 * reports an error after MAX_REDIRECT_HOPS rather than looping forever on a
 * redirect cycle.
 *
 * Returns { finalUrl, statusCode, redirectHops, fetchError, contentType, body }.
 * `body` is the HTML text, or null for a non-HTML response or a failed fetch.
 */
export async function fetchPage(url, opts) {
  let currentUrl = url
  let hops = 0

  for (;;) {
    let res
    let contentType = null
    let body = null
    try {
      const controller = new AbortController()
      // The timer covers the body too: a server that sends headers and then
      // stalls would otherwise hang the crawl for good.
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs)
      try {
        res = await fetch(currentUrl, {
          redirect: 'manual',
          headers: { 'user-agent': opts.userAgent, 'accept-language': NO_LANGUAGE },
          signal: controller.signal
        })
        contentType = res.headers.get('content-type')
        const redirecting = res.status >= 300 && res.status < 400 && res.headers.get('location')
        const isHtml = contentType === null || /text\/html|application\/xhtml\+xml/i.test(contentType)
        if (isHtml && !redirecting) body = decodeHtml(new Uint8Array(await res.arrayBuffer()), contentType)
        else await res.body?.cancel().catch(() => undefined) // never leave a body unread
      } finally {
        clearTimeout(timer)
      }
    } catch (err) {
      const message = err instanceof Error ? err.name : String(err)
      return {
        finalUrl: currentUrl,
        statusCode: null,
        redirectHops: hops,
        fetchError: message === 'AbortError' ? 'TIMEOUT' : message,
        contentType: null,
        body: null
      }
    }

    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      hops += 1
      if (hops > MAX_REDIRECT_HOPS) {
        return {
          finalUrl: currentUrl,
          statusCode: res.status,
          redirectHops: hops,
          fetchError: 'TOO_MANY_REDIRECTS',
          contentType: null,
          body: null
        }
      }
      try {
        currentUrl = new URL(res.headers.get('location'), currentUrl).toString()
      } catch {
        return {
          finalUrl: currentUrl,
          statusCode: res.status,
          redirectHops: hops,
          fetchError: 'INVALID_REDIRECT',
          contentType: null,
          body: null
        }
      }
      continue
    }

    return {
      finalUrl: currentUrl,
      statusCode: res.status,
      redirectHops: hops,
      fetchError: null,
      contentType,
      xRobotsTag: res.headers.get('x-robots-tag'),
      body
    }
  }
}
