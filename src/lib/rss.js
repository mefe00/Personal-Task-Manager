// RSS/Atom feeds for the dashboard news feed and the Settings validator.
// A feed is read straight from its site when the site allows it (CORS) and
// parsed with the browser's DOMParser; otherwise it goes through the free
// rss2json.com RSS-to-JSON API (no key: the 10 latest items per feed). Both
// paths resolve to the rss2json shape:
//   { feed: { title, link, image }, items: [{ title, link, pubDate, author,
//     thumbnail, description, content, enclosure: { link, type } }] }
const PROXY = 'https://api.rss2json.com/v1/api.json?rss_url='
const MAX_ITEMS = 10
const TIMEOUT = 8000

const text = (el, ...names) => {
  for (const name of names) {
    const value = el?.getElementsByTagName(name)[0]?.textContent?.trim()
    if (value) return value
  }
  return ''
}

// Atom links live in href attributes; prefer the rel="alternate" one.
const atomLink = (el) =>
  [...el.children].find((c) => c.nodeName === 'link' && (c.getAttribute('rel') || 'alternate') === 'alternate')
    ?.getAttribute('href') || ''

/** Parse RSS 2.0 or Atom XML into the rss2json shape. */
export function parseFeed(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const atom = root?.nodeName === 'feed'
  const channel = atom ? root : doc.getElementsByTagName('channel')[0]
  if (doc.getElementsByTagName('parsererror').length || !channel) {
    throw new Error('This URL is not an RSS or Atom feed')
  }

  const entries = [...doc.getElementsByTagName(atom ? 'entry' : 'item')].slice(0, MAX_ITEMS)
  return {
    feed: {
      title: text(channel, 'title'),
      link: atom ? atomLink(channel) : text(channel, 'link'),
      image: text(channel.getElementsByTagName('image')[0], 'url') || text(channel, 'icon', 'logo'),
    },
    items: entries.map((entry) => {
      const media = entry.getElementsByTagName('media:content')[0] || entry.getElementsByTagName('media:thumbnail')[0]
      const enclosure = entry.getElementsByTagName('enclosure')[0]
      return {
        title: text(entry, 'title'),
        link: atom ? atomLink(entry) : text(entry, 'link'),
        pubDate: text(entry, 'pubDate', 'published', 'updated', 'dc:date'),
        author: text(entry, 'dc:creator', 'name', 'author'),
        description: text(entry, 'description', 'summary'),
        content: text(entry, 'content:encoded', 'content'),
        thumbnail: media?.getAttribute('url') || '',
        enclosure: enclosure ? { link: enclosure.getAttribute('url'), type: enclosure.getAttribute('type') || '' } : null,
      }
    }),
  }
}

async function fetchDirect(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!res.ok) throw new Error(`Feed request failed (${res.status})`)
  return parseFeed(await res.text())
}

async function fetchViaProxy(url) {
  const res = await fetch(PROXY + encodeURIComponent(url), { signal: AbortSignal.timeout(TIMEOUT) })
  const data = await res.json().catch(() => null)
  if (data?.status !== 'ok') throw new Error(data?.message || `Feed request failed (${res.status})`)
  return data
}

/**
 * Fetch a feed: directly first, then through the RSS-to-JSON proxy. Throws a
 * readable error when neither path can read it.
 */
export async function fetchFeed(url) {
  try {
    return await fetchDirect(url)
  } catch {
    try {
      return await fetchViaProxy(url)
    } catch (err) {
      // Network/CORS failures (TypeError) and timeouts carry no useful message.
      throw new Error(
        err instanceof TypeError || err?.name === 'TimeoutError'
          ? 'The feed could not be read. Check the URL; some sites block reading their feed from a browser.'
          : err.message,
        { cause: err }
      )
    }
  }
}
