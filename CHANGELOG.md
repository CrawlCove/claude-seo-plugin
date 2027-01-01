# Changelog

## 1.1.7 (2027-01-01)

- A link the site writes to itself with `http://`, or with or without `www`, is followed at the site's own
  address. It used to be taken for another site's, so the page was never read and a broken one never
  reported. Same change as [seo-crawler-cli](https://github.com/CrawlCove/seo-crawler-cli) 1.2.11.

## 1.1.6 (2026-12-28)

- A site that sends the crawler to its own sign-in page, or a locked shop's `/password`, is no longer reported as
  one page with nothing wrong. The answer names the sign-in page and says the pages behind it were not checked.

## 1.1.5 (2026-12-28)

The crawler catches up with [seo-crawler-cli](https://github.com/CrawlCove/seo-crawler-cli) 1.2.9.

- No language is asked for. Node adds `accept-language: *` to every request, and some sites cannot
  read it: rhs.org.uk answered 404 on every page, so its working links were reported as broken.
- A page that gives no answer is asked once more, on its own, before links to it count as broken.
- A page that answers 401, 403, 418 or 429 refused the crawler. It says so, and links to it are not broken.
- A dead link counts once in the crawl summary. It counted twice, on the linking page and on its own.
- An error page, PDF or image is not counted as missing a title.
- Titles and descriptions on pages in Shift_JIS, ISO-8859-1 and other encodings read correctly.
- A server that sends headers and then stalls no longer holds up the crawl.

## 1.1.4 (2026-12-26)

- `crawl_site` and `get_issues` find a noindex in any robots tag on the page, in a `googlebot`
  tag, in the `X-Robots-Tag` header and as `none`, and say which one it was. Before, only the
  first robots tag counted. A header rule for another crawler (`otherbot: noindex`) does not.
- A `Crawl-delay` or `Sitemap` line between two `User-agent` lines in robots.txt no longer
  ends the group, as RFC 9309 says.

## 1.1.3 (2026-12-26)

- `crawl_site`: a start address that redirects to the same site under another spelling
  (`https://example.com` to `https://www.example.com`) is crawled there. It used to check
  one page and report no problems. A redirect to another site, such as a login service, is
  still not followed, and the answer now says so.

## 1.1.2 (2026-12-25)

- `ai-search-visibility`: recognises the section Cloudflare adds to a site's robots.txt,
  explains the shared `__usage_ai-training` line and who reads it, and points to Search
  Console's generative AI setting and its report with real clicks.

## 1.1.1 (2026-11-29)

- README: a second install route, `npx skills add CrawlCove/claude-seo-plugin`, which
  installs the seven skills in page mode, and a "Works in" table of what was tested.
- The crawl tools are also on npm now as `crawlcove-mcp` for agents that do not load
  the plugin.
- Links to crawlcove.com carry `utm_medium=referral`.

## 1.1.0 (2026-11-20)

- `duplicate-title` only compares pages that compete in search: a noindex page,
  a page whose canonical names another URL (a `?sort=` variant of a category)
  or a URL that redirected (`/blog` to `/blog/`) no longer counts. On
  [seo-test-site](https://github.com/CrawlCove/seo-test-site) the count goes
  from 31 to the 2 pages that really share a title. Same fix as
  [seo-mcp-server](https://github.com/CrawlCove/seo-mcp-server) 1.1.0.

## 1.0.0 (2026-11-15)

First release.

- Seven skills: `seo-audit`, `technical-seo`, `broken-links`, `on-page-seo`, `schema-markup`, `ai-search-visibility`, `site-migration-check`. Each works with the crawl tools and, where those are not available, from pages you paste or Claude fetches.
- A bundled local MCP server with six read-only tools: `crawl_site`, `load_export`, `get_issues`, `get_page`, `list_broken_links`, `list_pages`. Same tools and behaviour as [seo-mcp-server](https://github.com/CrawlCove/seo-mcp-server).
- The server is plain JavaScript with no dependencies: the crawler is a port of [crawlcove-cli](https://github.com/CrawlCove/seo-crawler-cli) 1.1.4 with a hand-written HTML scanner and robots.txt parser, and the MCP stdio protocol is hand-written.
- Tool answers are capped at about 25,000 characters and say how to narrow a list that was cut.
