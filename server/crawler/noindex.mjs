/**
 * Is a page kept out of Google? One answer for the crawl and for loaded exports,
 * the same as seo-crawler-cli and seo-mcp-server give.
 */

/** `none` is Google's short form of `noindex, nofollow`; "max-image-preview: none" is about pictures. */
function saysNoindex(directives) {
  const own = (directives ?? '').toLowerCase().replace(/max-[a-z-]+\s*:\s*[^\s,]+/g, '')
  return own.split(/[\s,]+/).some((word) => word === 'noindex' || word === 'none')
}

/** Directives that take a value after a colon, so the word before it is no crawler's name. */
const VALUED = /^(max-snippet|max-image-preview|max-video-preview|unavailable_after)$/i

/**
 * The X-Robots-Tag header's noindex, for Google or for everyone. A rule can name a
 * crawler ("otherbot: noindex, nofollow"), and that name holds until the next one.
 */
export function headerSaysNoindex(header) {
  let forGoogle = true
  for (const part of (header ?? '').split(',')) {
    const named = /^\s*([\w-]+)\s*:\s*(.*)$/s.exec(part)
    const isCrawler = named !== null && !VALUED.test(named[1])
    if (isCrawler) forGoogle = /^googlebot$/i.test(named[1])
    if (forGoogle && saysNoindex(isCrawler ? named[2] : part)) return true
  }
  return false
}

/** Where the page says noindex, in words, or null when it does not. */
export function noindexSource(page) {
  if (saysNoindex(page.robotsMeta)) return `robots meta: ${page.robotsMeta}`
  if (saysNoindex(page.googlebotMeta)) return `googlebot meta: ${page.googlebotMeta}`
  if (headerSaysNoindex(page.xRobotsTag)) return `X-Robots-Tag header: ${page.xRobotsTag}`
  return null
}
