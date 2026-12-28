import { noindexSource } from './noindex.mjs'

/**
 * Answers that turn this crawler away and say nothing about the page: a login (401), a firewall
 * (403, or 418 from some) and "too many requests" (429). People, and often Google, still get in.
 */
const REFUSED = [401, 403, 418, 429]

export function isRefused(page) {
  return REFUSED.includes(page.statusCode)
}

/** A page that answered with an error or not at all, and did not merely refuse us. */
export function isBroken(page) {
  return page.fetchError !== null || (page.statusCode !== null && page.statusCode >= 400 && !isRefused(page))
}

/** A redirect chain is 2+ hops. A single redirect (old URL to its new home) is normal and not flagged. */
const REDIRECT_CHAIN_MIN_HOPS = 2

/**
 * Count each category's issues across a crawl's pages: { brokenLinks, missingTitles, noindex, redirectChains }.
 *
 * As crawlcove-cli counts: a dead link counts once, on the page that links to it, and a failed page on its own
 * only when nothing crawled links to it. Titles and noindex count only on pages that answered 2xx, and a linked
 * PDF or image (h1Count is null) has no title to miss.
 */
export function summarizeChecks(result) {
  let brokenLinks = 0
  let missingTitles = 0
  let noindex = 0
  let redirectChains = 0

  const linked = new Set(result.pages.flatMap((page) => page.brokenInternalLinks))
  for (const page of result.pages) {
    brokenLinks += page.brokenInternalLinks.length
    if (isBroken(page) && !linked.has(page.url)) brokenLinks += 1
    const ok = page.statusCode !== null && page.statusCode >= 200 && page.statusCode < 300
    if (ok && page.h1Count !== null && (!page.title || page.title.trim() === '')) missingTitles += 1
    if (ok && noindexSource(page) !== null) noindex += 1
    if (page.redirectHops >= REDIRECT_CHAIN_MIN_HOPS) redirectChains += 1
  }

  return { brokenLinks, missingTitles, noindex, redirectChains }
}
