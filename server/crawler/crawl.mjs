/**
 * The crawler: a port of crawlcove-cli (https://github.com/CrawlCove/seo-crawler-cli)
 * to plain dependency-free JavaScript. Same traversal, same robots.txt
 * handling, same page fields.
 */

import { isBroken, summarizeChecks } from './checks.mjs'
import { fetchPage } from './fetchPage.mjs'
import { noindexSource } from './noindex.mjs'
import { parseHtml } from './parseHtml.mjs'
import { loadRobots, ROBOTS_IGNORED } from './robots.mjs'

/** Thrown when robots.txt disallows the seed URL itself, so there is nothing the crawl may fetch. */
export class SeedBlockedByRobotsError extends Error {
  constructor(seedUrl) {
    super(`robots.txt disallows ${seedUrl} for this crawler`)
    this.name = 'SeedBlockedByRobotsError'
    this.seedUrl = seedUrl
  }
}

/** The crawlcove-cli release this crawler was ported from. */
export const CRAWLER_VERSION = '1.1.7'

/**
 * The same user agent crawlcove-cli sends. The product token `crawlcove-cli`
 * is what robots.txt parsers match on (they cut at the first "/"), so a site's
 * `User-agent: crawlcove-cli` group applies to this plugin too. The URL is the
 * page written for someone who finds this string in an access log.
 */
export const DEFAULT_USER_AGENT = `crawlcove-cli/${CRAWLER_VERSION} (+https://crawlcove.com/open-source/crawlcove-cli)`

export const DEFAULT_CRAWL_OPTIONS = {
  maxPages: 100,
  /** At most this many requests in flight; each batch finishes before the next starts. */
  concurrency: 4,
  timeoutMs: 15_000,
  userAgent: DEFAULT_USER_AGENT,
  /** Skip robots.txt entirely. Off by default: only for sites you own or are authorised to crawl. */
  ignoreRobots: false,
  now: () => new Date()
}

/**
 * Whether two addresses are the same site under another spelling: http or
 * https, with or without www, or another port. Anywhere else is another site
 * (a login service, a parked domain) that nobody asked to crawl.
 */
export function isSameSite(a, b) {
  const host = (url) => new URL(url).hostname.replace(/^www\./, '')
  return host(a) === host(b)
}

const SIGN_IN_PATH = /(^|\/)(password|log-?in|sign-?in|sso|wp-login|auth|authenticate)(\.\w+)?(\/|$)/i

/** A locked site sends every address to one of these. Shopify's is /password. */
export function isSignInPage(url) {
  return SIGN_IN_PATH.test(new URL(url).pathname)
}

/**
 * A link to the crawled site as the crawl reads it: on `origin`, whatever mix of
 * www and http:// the page wrote. Null for a link to another site, or to another
 * port. A site that moved to https often kept http:// in its menu: 47 of 413
 * https sites measured had pages linked no other way, which were never read.
 */
export function onThisSite(link, origin) {
  try {
    const url = new URL(link)
    const site = new URL(origin)
    if (url.origin === site.origin) return link
    if (!isSameSite(link, origin) || url.port !== site.port) return null
    if (url.protocol !== site.protocol && !(url.protocol === 'http:' && site.protocol === 'https:')) return null
    return site.origin + url.pathname + url.search
  } catch {
    return null
  }
}

/**
 * Crawl `seedUrl`, following only same-origin links, breadth-first, up to
 * `opts.maxPages`. A start address that redirects to the same site under
 * another spelling (example.com to https://www.example.com) is crawled there. robots.txt is fetched first and a disallowed URL is never
 * fetched (it is listed in `robotsBlocked` instead) unless `opts.ignoreRobots`.
 * Throws SeedBlockedByRobotsError when the seed itself is disallowed.
 */
export async function crawlSite(seedUrl, opts) {
  let origin = new URL(seedUrl).origin
  let robots = opts.ignoreRobots ? ROBOTS_IGNORED : await loadRobots(origin, opts)
  let redirectedOffSite = null
  let redirectedToSignIn = null
  if (!robots.isAllowed(seedUrl)) throw new SeedBlockedByRobotsError(seedUrl)

  const visited = new Set([seedUrl])
  const queue = [seedUrl]
  const records = []
  const robotsBlocked = []
  let truncated = false

  while (queue.length > 0 && records.length < opts.maxPages) {
    const batchSize = Math.min(opts.concurrency, opts.maxPages - records.length)
    const batch = queue.splice(0, batchSize)
    const results = await Promise.all(batch.map((url) => fetchOne(url, opts)))

    // The first batch is the start address on its own.
    const landed = records.length === 0 ? results[0].page.finalUrl : null
    if (landed !== null && !isSameOrigin(landed, origin)) {
      if (isSameSite(landed, seedUrl)) {
        origin = new URL(landed).origin
        if (!opts.ignoreRobots) robots = await loadRobots(origin, opts)
        if (!robots.isAllowed(landed)) throw new SeedBlockedByRobotsError(landed)
        visited.add(landed)
      } else {
        redirectedOffSite = landed
      }
    }
    if (landed !== null && redirectedOffSite === null && isSignInPage(landed) && !isSignInPage(seedUrl)) {
      redirectedToSignIn = landed
    }

    for (const record of results) {
      record.internalLinks = ownLinks(record.internalLinks, origin)
      records.push(record)
      for (const link of record.internalLinks) {
        if (records.length + queue.length >= opts.maxPages) {
          truncated = true
          break
        }
        if (!visited.has(link)) {
          visited.add(link)
          if (robots.isAllowed(link)) queue.push(link)
          else robotsBlocked.push(link)
        }
      }
    }
  }
  if (queue.length > 0) truncated = true
  if (records.some((r) => r.page.statusCode !== null)) await askAgain(records, origin, opts)

  const brokenUrls = new Set(records.filter((r) => isBroken(r.page)).map((r) => r.page.url))
  const pages = records.map((r) => ({
    ...r.page,
    brokenInternalLinks: r.internalLinks.filter((link) => brokenUrls.has(link))
  }))

  return {
    seedUrl,
    siteOrigin: origin,
    redirectedOffSite,
    redirectedToSignIn,
    crawledAt: opts.now().toISOString(),
    maxPages: opts.maxPages,
    pageCount: pages.length,
    truncated,
    robotsIgnored: opts.ignoreRobots,
    robotsBlocked,
    summary: summarizeChecks({ pages }),
    pages
  }
}

/** The most pages that get a second try, so a site that went down does not double the crawl. */
const MAX_SECOND_TRIES = 20

/**
 * No answer at all is often a moment, not a fault: a server that is slow under
 * several requests at once answers a single one. Ask those pages once more, one
 * by one, before their links are called broken.
 */
async function askAgain(records, origin, opts) {
  const silent = records.flatMap((r, i) => (r.page.statusCode === null ? [i] : []))
  if (silent.length > MAX_SECOND_TRIES) return
  for (const i of silent) {
    const second = await fetchOne(records[i].page.url, opts)
    if (second.page.statusCode === null) continue
    second.internalLinks = ownLinks(second.internalLinks, origin)
    records[i] = second
  }
}

function ownLinks(links, origin) {
  return [...new Set(links.flatMap((link) => onThisSite(link, origin) ?? []))]
}

function isSameOrigin(url, origin) {
  try {
    return new URL(url).origin === origin
  } catch {
    return false
  }
}

async function fetchOne(url, opts) {
  const raw = await fetchPage(url, opts)
  if (raw.body === null) {
    return {
      page: {
        url,
        finalUrl: raw.finalUrl,
        statusCode: raw.statusCode,
        redirectHops: raw.redirectHops,
        fetchError: raw.fetchError,
        title: null,
        titleLength: null,
        metaDescription: null,
        metaLength: null,
        h1Count: null,
        canonical: null,
        robotsMeta: null,
        googlebotMeta: null,
        xRobotsTag: null,
        indexable: false,
        brokenInternalLinks: []
      },
      internalLinks: []
    }
  }

  const parsed = parseHtml(raw.body, raw.finalUrl)
  const directives = { robotsMeta: parsed.robotsMeta, googlebotMeta: parsed.googlebotMeta, xRobotsTag: raw.xRobotsTag ?? null }
  return {
    page: {
      url,
      finalUrl: raw.finalUrl,
      statusCode: raw.statusCode,
      redirectHops: raw.redirectHops,
      fetchError: raw.fetchError,
      title: parsed.title,
      titleLength: parsed.title?.length ?? null,
      metaDescription: parsed.metaDescription,
      metaLength: parsed.metaDescription?.length ?? null,
      h1Count: parsed.h1Count,
      canonical: parsed.canonical,
      ...directives,
      indexable: raw.statusCode === 200 && noindexSource(directives) === null,
      brokenInternalLinks: []
    },
    internalLinks: parsed.links
  }
}
