import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X,
  ArrowUpRight,
  Heart,
  MessageCircle,
  Send,
  Bookmark,
  ExternalLink,
  AlertTriangle,
  Sparkles,
  Cpu,
  Rocket,
  Atom,
  Globe,
  FlaskConical,
  TrendingUp,
  Newspaper,
  Code2,
  BrainCircuit,
  Flag,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { cn } from '../../lib/utils'
import { fetchFeed } from '../../lib/rss'
import { usePreferences } from '../../contexts/PreferencesContext'

// ponytail: hard stop for the infinite scroll (about 200 posts); raise it if
// people really scroll that far.
const PAGE_LIMIT = 8
const MARKS_KEY = 'planning.feed.marks'
const SOURCE_TIMEOUT = 8000

// The preview card and the opened sheet share this layout id, so the card
// itself travels to the center of the screen and grows into the feed.
const FEED_LAYOUT_ID = 'news-feed'
const MORPH = { type: 'spring', stiffness: 300, damping: 32, mass: 0.9 }

const pad = (n) => String(n).padStart(2, '0')

function stripHtml(html) {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

// Wikipedia "In the news" stories carry their date as an HTML comment: <!--Oct 21-->
function dateFromComment(html) {
  const m = /<!--\s*([A-Z][a-z]{2} \d{1,2})\s*-->/.exec(html || '')
  if (!m) return ''
  const now = new Date()
  const d = new Date(`${m[1]}, ${now.getFullYear()}`)
  if (Number.isNaN(d.getTime())) return ''
  if (d > now) d.setFullYear(d.getFullYear() - 1)
  return d.toISOString()
}

// Keyless, CORS-friendly sources (verified from the browser). Each maps its
// payload into the shared post shape; `url(page)` drives the infinite scroll.
const SOURCES = [
  {
    url: (p) =>
      `https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=points%3E40&hitsPerPage=12&page=${p}`,
    parse: (data) =>
      (data?.hits || [])
        .filter((h) => h?.title)
        .map((h) => ({
          title: h.title,
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
          discussion: `https://news.ycombinator.com/item?id=${h.objectID}`,
          description: stripHtml(h.story_text),
          source: 'Hacker News',
          byline: h.url ? hostOf(h.url) : `by ${h.author}`,
          date: h.created_at,
          image: null,
          score: h.points,
          scoreUnit: 'points',
          comments: h.num_comments,
          fallback: 'Technology',
        })),
  },
  {
    url: (p) => `https://dev.to/api/articles?per_page=10&page=${p + 1}`,
    parse: (data) =>
      (Array.isArray(data) ? data : [])
        .filter((a) => a?.title)
        .map((a) => ({
          title: a.title,
          url: a.url,
          discussion: `${a.url}#comments`,
          description: a.description || '',
          source: 'DEV Community',
          byline: a.user?.name ? `by ${a.user.name}` : 'dev.to',
          avatar: a.user?.profile_image_90 || null,
          date: a.published_at,
          image: a.cover_image || a.social_image || null,
          ratio: '1000 / 420',
          score: a.positive_reactions_count,
          scoreUnit: 'reactions',
          comments: a.comments_count,
          fallback: 'Programming',
        })),
  },
  {
    url: (p) => `https://api.spaceflightnewsapi.net/v4/articles/?limit=6&offset=${p * 6}`,
    parse: (data) =>
      (data?.results || [])
        .filter((a) => a?.title)
        .map((a) => ({
          title: a.title,
          url: a.url,
          description: a.summary || '',
          source: a.news_site || 'Spaceflight News',
          byline: hostOf(a.url),
          date: a.published_at,
          image: a.image_url || null,
          ratio: '4 / 3',
          fallback: 'Space',
        })),
  },
  {
    firstPageOnly: true,
    url: () => {
      const d = new Date()
      return `https://en.wikipedia.org/api/rest_v1/feed/featured/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`
    },
    parse: (data) =>
      (data?.news || []).map((n) => {
        const link = n.links?.[0]
        const pictured = n.links?.find((l) => l.thumbnail || l.originalimage)
        const original = pictured?.originalimage
        return {
          title: stripHtml(n.story),
          url: link?.content_urls?.desktop?.page || 'https://en.wikipedia.org/wiki/Portal:Current_events',
          description: link?.extract || '',
          source: 'Wikipedia',
          byline: 'In the news',
          date: dateFromComment(n.story),
          image: original && original.width <= 2400 ? original.source : pictured?.thumbnail?.source || null,
          ratio: '4 / 3',
          fallback: 'World',
        }
      }),
  },
]

// rss2json reports pubDate as "YYYY-MM-DD hh:mm:ss" in UTC.
function feedDate(value) {
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value || '') ? `${value.replace(' ', 'T')}Z` : value || ''
}

const firstImage = (html) => /<img[^>]+src=["']([^"']+)["']/i.exec(html || '')?.[1] || null

// A feed the user added in Settings ({ url, title }). Feeds have no paging,
// so they join the first page only.
function rssSource(feed) {
  return {
    firstPageOnly: true,
    load: async () => {
      const data = await fetchFeed(feed.url)
      return data.items.map((item) => ({
        title: stripHtml(item.title),
        url: item.link,
        description: stripHtml(item.description).slice(0, 400),
        source: feed.title || data.feed?.title || hostOf(feed.url),
        byline: item.author ? `by ${item.author}` : hostOf(data.feed?.link || feed.url),
        avatar: data.feed?.image || null,
        date: feedDate(item.pubDate),
        image:
          item.thumbnail ||
          (item.enclosure?.type?.startsWith('image') ? item.enclosure.link : null) ||
          firstImage(item.content || item.description),
        ratio: '16 / 9',
        fallback: 'General',
      }))
    },
  }
}

// Keyword-based category detection from the headline and summary.
const CATEGORY_RULES = [
  { label: 'Quantum', keywords: ['quantum', 'qubit', 'qubits', 'superposition', 'entanglement'] },
  { label: 'AI', keywords: ['ai', 'artificial intelligence', 'machine learning', 'openai', 'deepmind', 'chatgpt', 'llm', 'llms', 'neural network', 'agi', 'gemini', 'claude', 'anthropic'] },
  { label: 'Space', keywords: ['spacex', 'nasa', 'esa', 'rocket', 'galaxy', 'mars', 'moon', 'astronaut', 'orbit', 'satellite', 'artemis'] },
  { label: 'Turkey', keywords: ['turkey', 'turkish', 'ankara', 'istanbul', 'erdogan'] },
  { label: 'World', keywords: ['war', 'conflict', 'sanction', 'sanctions', 'election', 'summit', 'ceasefire', 'invasion', 'diplomat', 'minister', 'military', 'protest', 'protests'] },
  { label: 'Science', keywords: ['scientist', 'scientists', 'research', 'study', 'physics', 'biology', 'genome', 'discovery', 'climate', 'cancer', 'experiment'] },
  { label: 'Economy', keywords: ['economy', 'market', 'inflation', 'stock', 'stocks', 'trade', 'banking', 'gdp', 'tariff', 'tariffs'] },
  { label: 'Technology', keywords: ['technology', 'chip', 'chips', 'semiconductor', 'software', 'startup', 'smartphone', 'cyber', 'processor', 'robot', 'gadget', 'hardware'] },
].map((rule) => ({ ...rule, pattern: new RegExp(`\\b(${rule.keywords.join('|')})\\b`, 'i') }))

function detectCategory(article) {
  const haystack = `${article.title} ${article.description}`
  return CATEGORY_RULES.find((rule) => rule.pattern.test(haystack))?.label || article.fallback || 'General'
}

// Story bubble, text-post backdrop and icon per category.
const CATEGORY_STYLE = {
  All: { icon: Sparkles, gradient: 'from-[#0a84ff] to-[#5e5ce6]' },
  AI: { icon: BrainCircuit, gradient: 'from-[#5e5ce6] to-[#bf5af2]' },
  Technology: { icon: Cpu, gradient: 'from-[#0071e3] to-[#30b0c7]' },
  Programming: { icon: Code2, gradient: 'from-[#248a3d] to-[#30b0c7]' },
  Space: { icon: Rocket, gradient: 'from-[#1c1c3c] to-[#5e5ce6]' },
  Science: { icon: FlaskConical, gradient: 'from-[#00a39b] to-[#248a3d]' },
  Quantum: { icon: Atom, gradient: 'from-[#5856d6] to-[#0a84ff]' },
  World: { icon: Globe, gradient: 'from-[#ff9f0a] to-[#ff375f]' },
  Turkey: { icon: Flag, gradient: 'from-[#ff3b30] to-[#b0102b]' },
  Economy: { icon: TrendingUp, gradient: 'from-[#ff9500] to-[#d14900]' },
  General: { icon: Newspaper, gradient: 'from-[#8e8e93] to-[#48484a]' },
  Saved: { icon: Bookmark, gradient: 'from-[#ff2d55] to-[#ff9f0a]' },
}
const styleFor = (category) => CATEGORY_STYLE[category] || CATEGORY_STYLE.General

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const UNITS = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
]
function timeAgo(value) {
  const t = new Date(value).getTime()
  if (!t) return ''
  const seconds = (t - Date.now()) / 1000
  const unit = UNITS.find(([, size]) => Math.abs(seconds) >= size)
  return unit ? rtf.format(Math.round(seconds / unit[1]), unit[0]) : 'just now'
}

// Round-robin merge so photo posts, text posts and sources alternate.
function interleave(lists) {
  const out = []
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    lists.forEach((l) => i < l.length && out.push(l[i]))
  }
  return out
}

async function fetchPage(page, extraSources) {
  const results = await Promise.allSettled(
    [...SOURCES, ...extraSources].filter((s) => page === 0 || !s.firstPageOnly).map(async (s) => {
      if (s.load) return s.load()
      // One slow source must not hold the whole page back.
      const res = await fetch(s.url(page), { signal: AbortSignal.timeout(SOURCE_TIMEOUT) })
      if (!res.ok) throw new Error(`News request failed (${res.status})`)
      return s.parse(await res.json())
    })
  )
  return interleave(
    results
      .filter((r) => r.status === 'fulfilled')
      // Only http(s) links ever reach an href: user feeds could carry javascript: URLs.
      .map((r) =>
        r.value.filter((a) => a.title && /^https?:\/\//i.test(a.url)).map((a) => ({ ...a, category: detectCategory(a) }))
      )
  )
}

function readMarks() {
  try {
    const stored = JSON.parse(localStorage.getItem(MARKS_KEY))
    return { liked: stored?.liked || [], saved: stored?.saved || [] }
  } catch {
    return { liked: [], saved: [] }
  }
}

// ---------------------------------------------------------------------------

function StoryBubble({ label, active, onSelect }) {
  const { icon: Icon, gradient } = styleFor(label)
  return (
    <button
      onClick={onSelect}
      aria-pressed={active}
      className="snap-start shrink-0 flex flex-col items-center gap-1.5 w-[4.5rem] focus-visible:outline-offset-4"
    >
      <span className="relative grid place-items-center w-16 h-16 rounded-full">
        {active ? (
          <motion.span
            className="absolute inset-0 rounded-full story-ring"
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 6, ease: 'linear' }}
          />
        ) : (
          <span className="absolute inset-0 rounded-full bg-ink/15" />
        )}
        <motion.span
          animate={{ scale: active ? 1 : 0.94 }}
          transition={{ type: 'spring', stiffness: 400, damping: 20 }}
          className={cn(
            'relative grid place-items-center w-[calc(100%-5px)] h-[calc(100%-5px)] rounded-full border-[3px] border-[var(--canvas)] bg-gradient-to-br text-white',
            gradient
          )}
        >
          <Icon className="w-6 h-6" strokeWidth={1.75} />
        </motion.span>
      </span>
      <span
        className={cn(
          'w-full truncate text-center text-xs',
          active ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
        )}
      >
        {label}
      </span>
    </button>
  )
}

function PostSkeleton() {
  return (
    <div className="panel rounded-3xl overflow-hidden" aria-hidden="true">
      <div className="flex items-center gap-3 p-4">
        <div className="w-9 h-9 rounded-full shimmer" />
        <div className="space-y-1.5">
          <div className="h-3 w-28 rounded-full shimmer" />
          <div className="h-2.5 w-20 rounded-full shimmer" />
        </div>
      </div>
      <div className="aspect-[4/3] shimmer" />
      <div className="p-4 space-y-2">
        <div className="h-3 w-3/4 rounded-full shimmer" />
        <div className="h-3 w-1/2 rounded-full shimmer" />
      </div>
    </div>
  )
}

function Post({ article, liked, saved, onLike, onSave }) {
  const { icon: CategoryIcon, gradient } = styleFor(article.category)
  const [imageState, setImageState] = useState(article.image ? 'loading' : 'none') // loading | loaded | failed | none
  const [burst, setBurst] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const lastTap = useRef(0)
  const photo = imageState === 'loading' || imageState === 'loaded'

  // Double tap (or double click) the media to like, like Instagram.
  const handleMediaTap = () => {
    const now = Date.now()
    if (now - lastTap.current < 300) {
      if (!liked) onLike()
      setBurst((b) => b + 1)
      lastTap.current = 0
    } else {
      lastTap.current = now
    }
  }

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: article.title, url: article.url })
      } else {
        await navigator.clipboard.writeText(article.url)
        toast.success('Link copied')
      }
    } catch (err) {
      if (err?.name !== 'AbortError') toast.error('Could not share this link')
    }
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 48, scale: 0.96 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, margin: '0px 0px -60px 0px' }}
      transition={{ type: 'spring', stiffness: 160, damping: 22 }}
      className="panel rounded-3xl overflow-hidden"
    >
      {/* Header */}
      <header className="flex items-center gap-3 px-4 py-3">
        {article.avatar ? (
          <img
            src={article.avatar}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-full object-cover bg-ink/10"
          />
        ) : (
          <span className={cn('grid place-items-center w-9 h-9 rounded-full bg-gradient-to-br text-white text-sm font-bold', gradient)}>
            {article.source.charAt(0)}
          </span>
        )}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{article.source}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{article.byline || article.category}</p>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-well text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          <CategoryIcon className="w-3 h-3" />
          {article.category}
        </span>
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 h-8 px-3 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors"
        >
          Read
          <ExternalLink className="w-3 h-3" />
        </a>
      </header>

      {/* Media: photo, or a typographic card for text-only stories */}
      <div className="relative select-none cursor-pointer" onClick={handleMediaTap}>
        {photo ? (
          <div className="relative overflow-hidden bg-ink/5" style={{ aspectRatio: article.ratio }}>
            {imageState === 'loading' && <div className="absolute inset-0 shimmer" />}
            <img
              src={article.image}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              draggable="false"
              onLoad={() => setImageState('loaded')}
              onError={() => setImageState('failed')}
              className={cn(
                'absolute inset-0 w-full h-full object-cover transition-[opacity,transform,filter] duration-700 ease-out',
                imageState === 'loaded' ? 'opacity-100 scale-100 blur-0' : 'opacity-0 scale-105 blur-xl'
              )}
            />
          </div>
        ) : (
          <div className={cn('relative aspect-[4/3] overflow-hidden bg-gradient-to-br text-white', gradient)}>
            <CategoryIcon
              aria-hidden="true"
              strokeWidth={1}
              className="absolute -top-6 -right-6 w-48 h-48 opacity-15"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
              <h3 className="text-[clamp(1.3rem,4.6vw,1.9rem)] font-bold leading-[1.15] tracking-tight line-clamp-5">
                {article.title}
              </h3>
              {article.byline && <p className="mt-3 text-sm font-medium text-white/80">{article.byline}</p>}
            </div>
          </div>
        )}

        {/* Double-tap heart */}
        <AnimatePresence>
          {burst > 0 && (
            <motion.span
              key={burst}
              className="pointer-events-none absolute inset-0 grid place-items-center"
              initial={{ opacity: 0, scale: 0.2 }}
              animate={{ opacity: [0, 1, 1, 0], scale: [0.2, 1.25, 1, 1.1] }}
              transition={{ duration: 0.9, times: [0, 0.25, 0.6, 1], ease: 'easeOut' }}
            >
              <Heart className="w-24 h-24 fill-white text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.35)]" />
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 px-2 pt-2">
        <motion.button
          whileTap={{ scale: 0.8 }}
          onClick={onLike}
          aria-pressed={liked}
          aria-label={liked ? 'Unlike' : 'Like'}
          className="grid place-items-center w-10 h-10 rounded-full hover:bg-ink/5"
        >
          <motion.span
            key={liked ? 'on' : 'off'}
            initial={{ scale: liked ? 0.4 : 1 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 600, damping: 14 }}
          >
            <Heart
              className={cn('w-6 h-6', liked ? 'fill-[#ff3b30] text-[#ff3b30]' : 'text-slate-900 dark:text-white')}
              strokeWidth={1.75}
            />
          </motion.span>
        </motion.button>
        {article.discussion && (
          <a
            href={article.discussion}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open the discussion on ${article.source}`}
            className="grid place-items-center w-10 h-10 rounded-full hover:bg-ink/5 text-slate-900 dark:text-white"
          >
            <MessageCircle className="w-6 h-6 -scale-x-100" strokeWidth={1.75} />
          </a>
        )}
        <motion.button
          whileTap={{ scale: 0.8 }}
          onClick={share}
          aria-label="Share"
          className="grid place-items-center w-10 h-10 rounded-full hover:bg-ink/5 text-slate-900 dark:text-white"
        >
          <Send className="w-[22px] h-[22px]" strokeWidth={1.75} />
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.8 }}
          onClick={onSave}
          aria-pressed={saved}
          aria-label={saved ? 'Remove from saved' : 'Save'}
          className="ml-auto grid place-items-center w-10 h-10 rounded-full hover:bg-ink/5 text-slate-900 dark:text-white"
        >
          <motion.span
            key={saved ? 'on' : 'off'}
            initial={{ y: saved ? -6 : 0 }}
            animate={{ y: 0 }}
            transition={{ type: 'spring', stiffness: 600, damping: 14 }}
          >
            <Bookmark className={cn('w-6 h-6', saved && 'fill-current')} strokeWidth={1.75} />
          </motion.span>
        </motion.button>
      </div>

      {/* Caption */}
      <div className="px-4 pb-4 pt-1 text-sm">
        {article.score > 0 && (
          <p className="font-semibold text-slate-900 dark:text-white">
            {article.score.toLocaleString('en-US')} {article.scoreUnit}
          </p>
        )}
        {photo && (
          <h3 className="mt-1 text-[15px] leading-snug text-slate-900 dark:text-white">
            <span className="font-semibold">{article.source}</span>{' '}
            <a href={article.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
              {article.title}
            </a>
          </h3>
        )}
        {article.description && (
          <p className={cn('mt-1 text-slate-600 dark:text-slate-300', !expanded && 'line-clamp-2')}>
            {article.description}
          </p>
        )}
        {article.description?.length > 140 && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="mt-0.5 text-slate-500 dark:text-slate-400 font-medium"
          >
            {expanded ? 'less' : 'more'}
          </button>
        )}
        {article.discussion && article.comments > 0 && (
          <a
            href={article.discussion}
            target="_blank"
            rel="noopener noreferrer"
            className="block mt-1 text-slate-500 dark:text-slate-400 hover:underline"
          >
            View all {article.comments.toLocaleString('en-US')} comments
          </a>
        )}
        {article.date && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{timeAgo(article.date)}</p>}
      </div>
    </motion.article>
  )
}

function PreviewTile({ article, className }) {
  const { icon: CategoryIcon, gradient } = styleFor(article.category)
  const [failed, setFailed] = useState(false)

  return (
    <span
      className={cn(
        'relative block aspect-[4/5] sm:aspect-square rounded-2xl overflow-hidden bg-gradient-to-br text-white',
        gradient,
        className
      )}
    >
      {article.image && !failed ? (
        <img
          src={article.image}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable="false"
          onError={() => setFailed(true)}
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
        />
      ) : (
        <CategoryIcon aria-hidden="true" strokeWidth={1} className="absolute -top-4 -right-4 w-28 h-28 opacity-20" />
      )}
      <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
      <span className="absolute top-2.5 left-2.5 max-w-[calc(100%-1.25rem)] truncate px-2 py-0.5 rounded-full bg-black/35 backdrop-blur-md text-[11px] font-semibold">
        {article.source}
      </span>
      <span className="absolute inset-x-0 bottom-0 p-3 text-[13px] sm:text-sm font-semibold leading-snug line-clamp-3">
        {article.title}
      </span>
    </span>
  )
}

/** Closed state: a dashboard card with the freshest stories. */
function FeedPreview({ items, status, lifted, onOpen, buttonRef }) {
  const tiles = useMemo(
    () => [...items.filter((a) => a.image), ...items.filter((a) => !a.image)].slice(0, 3),
    [items]
  )
  const summary =
    status === 'ready'
      ? `${items.length} fresh stories`
      : status === 'loading'
        ? 'Loading the latest stories…'
        : 'The feed could not be loaded. Tap to try again.'

  return (
    <motion.button
      ref={buttonRef}
      layoutId={FEED_LAYOUT_ID}
      transition={MORPH}
      onClick={onOpen}
      aria-haspopup="dialog"
      // Lifted above the scrim while it travels back from the open sheet.
      style={{ borderRadius: 24, zIndex: lifted ? 61 : undefined }}
      className="group panel relative block w-full overflow-hidden p-4 sm:p-5 text-left"
    >
      {/* `layout` keeps the contents undistorted while the card morphs */}
      <motion.span layout className="block">
        <span className="flex items-center gap-3">
          <span className="grid place-items-center w-10 h-10 shrink-0 rounded-full story-ring">
            <span className="grid place-items-center w-[calc(100%-4px)] h-[calc(100%-4px)] rounded-full bg-[var(--panel)]">
              <Newspaper className="w-[18px] h-[18px] text-slate-900 dark:text-white" strokeWidth={1.75} />
            </span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-slate-900 dark:text-white">News</span>
            <span className="block text-sm text-slate-500 dark:text-slate-400 truncate">{summary}</span>
          </span>
          <span className="shrink-0 flex items-center gap-1 h-8 pl-3 pr-2.5 rounded-full bg-blue-600 text-white text-xs font-semibold transition-colors group-hover:bg-blue-700">
            Open
            <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </span>
        </span>

        {status !== 'error' && (
          <span className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
            {status === 'loading'
              ? [0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className={cn('block aspect-[4/5] sm:aspect-square rounded-2xl shimmer', i === 2 && 'hidden sm:block')}
                  />
                ))
              : tiles.map((article, i) => (
                  <PreviewTile key={article.url} article={article} className={i === 2 ? 'hidden sm:block' : ''} />
                ))}
          </span>
        )}
      </motion.span>
    </motion.button>
  )
}

/** Open state: the full feed in a sheet at the center of the screen. */
function FeedSheet({ onClose, scrollerRef, children }) {
  const closeRef = useRef(null)

  useEffect(() => {
    const html = document.documentElement
    const previousOverflow = html.style.overflow
    const previousGutter = html.style.scrollbarGutter
    // Freeze the page behind the sheet; the stable gutter stops it shifting.
    html.style.scrollbarGutter = 'stable'
    html.style.overflow = 'hidden'
    closeRef.current?.focus({ preventScroll: true })

    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => {
      html.style.overflow = previousOverflow
      html.style.scrollbarGutter = previousGutter
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return createPortal(
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25 }}
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 z-[60] bg-black/35 backdrop-blur-md"
      />
      <div className="fixed inset-0 z-[60] flex items-center justify-center pointer-events-none px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-6">
        <motion.div
          layoutId={FEED_LAYOUT_ID}
          transition={MORPH}
          role="dialog"
          aria-modal="true"
          aria-labelledby="feed-title"
          style={{ borderRadius: 28 }}
          className="pointer-events-auto relative w-full max-w-[600px] h-full max-h-[960px] overflow-hidden bg-[var(--canvas)] shadow-[0_40px_120px_-24px_rgb(0_0_0/0.55)]"
        >
          <motion.div
            layout
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { delay: 0.1, duration: 0.25 } }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            className="flex flex-col h-full"
          >
            <header className="shrink-0 flex items-start gap-3 px-5 sm:px-6 pt-5 pb-3">
              <div className="min-w-0 flex-1">
                <h2 id="feed-title" className="text-2xl font-bold text-slate-900 dark:text-white">
                  News
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Hacker News, DEV, Spaceflight News, Wikipedia and your own feeds. Double-tap a post to like it.
                </p>
              </div>
              <button
                ref={closeRef}
                onClick={onClose}
                aria-label="Close the news feed"
                className="grid place-items-center w-9 h-9 shrink-0 rounded-full bg-ink/10 text-slate-700 dark:text-slate-200 hover:bg-ink/15"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </header>

            <div ref={scrollerRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-5 pb-10">
              <div className="max-w-[560px] mx-auto">{children}</div>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </>,
    document.body
  )
}

/**
 * NewsCard - Instagram-style news feed for the dashboard.
 * On the dashboard it is a compact card with the freshest stories; tapping it
 * carries the card to the center of the screen, where it opens into the full,
 * scrollable feed (Escape, the close button or the backdrop close it again).
 * Stories along the top filter by category (detected from each headline),
 * posts show the article photo (or a typographic card for text-only
 * stories) with like, discussion, share and save actions. Double-tap the
 * media to like. More posts load as you scroll, page by page, from Hacker
 * News, DEV, Spaceflight News, Wikipedia's "In the news" and the RSS feeds
 * added in Settings. Likes and saved posts stay in this browser.
 */
export default function NewsCard() {
  const { preferences, loading: preferencesLoading } = usePreferences()
  const [items, setItems] = useState([])
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [hasMore, setHasMore] = useState(true)
  const [busy, setBusy] = useState(false)
  const [category, setCategory] = useState('All')
  const [marks, setMarks] = useState(readMarks)
  const [open, setOpen] = useState(false)
  const [lifted, setLifted] = useState(false)
  const [slotHeight, setSlotHeight] = useState(0)
  const [pagesLoaded, setPagesLoaded] = useState(0)
  const nextPage = useRef(0)
  const seen = useRef(new Set())
  const busyRef = useRef(false)
  const alive = useRef(true)
  const sentinel = useRef(null)
  const scroller = useRef(null)
  const slot = useRef(null)
  const previewButton = useRef(null)
  const feedSources = useRef([])

  // RSS feeds from Settings join the built-in sources.
  const feeds = preferences?.news_sources
  useEffect(() => {
    feedSources.current = (Array.isArray(feeds) ? feeds : []).filter((f) => f?.url).map(rssSource)
  }, [feeds])

  const loadMore = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    const page = nextPage.current
    const fetched = await fetchPage(page, feedSources.current)
    const batch = fetched.filter((a) => !seen.current.has(a.url) && seen.current.add(a.url))
    busyRef.current = false
    if (!alive.current) return
    nextPage.current = page + 1
    setPagesLoaded(page + 1)
    setItems((prev) => [...prev, ...batch])
    // A page of repeats (sources shift between requests) is not the end.
    setHasMore(fetched.length > 0 && page + 1 < PAGE_LIMIT)
    setStatus((s) => (s !== 'loading' ? s : batch.length ? 'ready' : 'error'))
    setBusy(false)
  }, [])

  // First page once the preferences (and with them the user's feeds) are in.
  useEffect(() => {
    if (preferencesLoading) return
    alive.current = true
    loadMore()
    return () => {
      alive.current = false
    }
  }, [loadMore, preferencesLoading])

  // Infinite scroll inside the open sheet: load the next page well before the
  // end comes into view. Re-observing after every page (even one of repeats)
  // re-checks a sentinel that is still visible.
  useEffect(() => {
    const el = sentinel.current
    if (!open || !el || !hasMore || status !== 'ready') return
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(), {
      root: scroller.current,
      rootMargin: '0px 0px 900px 0px',
    })
    io.observe(el)
    return () => io.disconnect()
  }, [open, hasMore, status, loadMore, pagesLoaded, category])

  useEffect(() => {
    try {
      localStorage.setItem(MARKS_KEY, JSON.stringify(marks))
    } catch {
      // Storage unavailable (private mode): marks last for this visit only.
    }
  }, [marks])

  const liked = useMemo(() => new Set(marks.liked), [marks.liked])
  const savedUrls = useMemo(() => new Set(marks.saved.map((a) => a.url)), [marks.saved])

  const toggleLike = (article) =>
    setMarks((m) => ({
      ...m,
      liked: liked.has(article.url) ? m.liked.filter((u) => u !== article.url) : [article.url, ...m.liked].slice(0, 500),
    }))
  const toggleSave = (article) => {
    const isSaved = savedUrls.has(article.url)
    setMarks((m) => ({
      ...m,
      saved: isSaved ? m.saved.filter((a) => a.url !== article.url) : [article, ...m.saved].slice(0, 100),
    }))
    toast.success(isSaved ? 'Removed from saved' : 'Saved')
  }

  const categories = useMemo(() => {
    const counts = {}
    items.forEach((a) => {
      counts[a.category] = (counts[a.category] || 0) + 1
    })
    const ordered = Object.keys(counts).sort((a, b) => counts[b] - counts[a])
    return ['All', ...ordered, ...(marks.saved.length ? ['Saved'] : [])]
  }, [items, marks.saved.length])

  const activeCategory = categories.includes(category) ? category : 'All'
  const visible =
    activeCategory === 'All'
      ? items
      : activeCategory === 'Saved'
        ? marks.saved
        : items.filter((a) => a.category === activeCategory)

  const retry = () => {
    nextPage.current = 0
    setHasMore(true)
    setStatus('loading')
    loadMore()
  }

  const openFeed = () => {
    // Hold the card's place in the dashboard while it is away.
    setSlotHeight(slot.current?.offsetHeight || 0)
    setOpen(true)
    if (status === 'error') retry()
  }
  const closeFeed = useCallback(() => {
    setLifted(true)
    setOpen(false)
  }, [])
  const settle = () => {
    setLifted(false)
    previewButton.current?.focus({ preventScroll: true })
  }

  return (
    <>
      <div ref={slot} style={open ? { height: slotHeight } : undefined}>
        {!open && (
          <FeedPreview items={items} status={status} lifted={lifted} onOpen={openFeed} buttonRef={previewButton} />
        )}
      </div>

      <AnimatePresence onExitComplete={settle}>
        {open && (
          <FeedSheet onClose={closeFeed} scrollerRef={scroller}>
            {/* Stories: category filters */}
            {status === 'ready' && (
              <div className="relative -mx-3 sm:mx-0 mb-5">
                <div className="flex gap-2 overflow-x-auto no-scrollbar snap-x px-3 sm:px-1 py-1">
                  {categories.map((label) => (
                    <StoryBubble
                      key={label}
                      label={label}
                      active={activeCategory === label}
                      onSelect={() => setCategory(label)}
                    />
                  ))}
                </div>
              </div>
            )}

            {status === 'loading' && (
              <div className="space-y-6">
                <PostSkeleton />
                <PostSkeleton />
              </div>
            )}

            {status === 'error' && (
              <div className="panel rounded-3xl flex flex-col items-center gap-3 px-6 py-12 text-center">
                <AlertTriangle className="w-7 h-7 text-slate-400" />
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  The news feed could not be loaded. Check your connection, then try again.
                </p>
                <button
                  onClick={retry}
                  className="flex items-center gap-2 h-10 px-4 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                >
                  <RefreshCw className="w-4 h-4" />
                  Try again
                </button>
              </div>
            )}

            {status === 'ready' && (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeCategory}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="space-y-6"
                >
                  {visible.map((article) => (
                    <Post
                      key={article.url}
                      article={article}
                      liked={liked.has(article.url)}
                      saved={savedUrls.has(article.url)}
                      onLike={() => toggleLike(article)}
                      onSave={() => toggleSave(article)}
                    />
                  ))}

                  {activeCategory === 'Saved' && visible.length === 0 && (
                    <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                      Nothing saved yet. Tap the bookmark on a post to keep it here.
                    </p>
                  )}
                </motion.div>
              </AnimatePresence>
            )}

            {status === 'ready' && activeCategory !== 'Saved' && (
              <div ref={sentinel} className="pt-6">
                {busy && <PostSkeleton />}
                {!hasMore && (
                  <div className="flex flex-col items-center gap-2 py-10 text-center">
                    <span className="grid place-items-center w-14 h-14 rounded-full story-ring">
                      <span className="grid place-items-center w-[calc(100%-4px)] h-[calc(100%-4px)] rounded-full bg-[var(--canvas)]">
                        <CheckCircle2 className="w-7 h-7 text-slate-900 dark:text-white" strokeWidth={1.5} />
                      </span>
                    </span>
                    <p className="font-semibold text-slate-900 dark:text-white">You&apos;re all caught up</p>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      You&apos;ve seen the latest {items.length} posts.
                    </p>
                  </div>
                )}
              </div>
            )}
          </FeedSheet>
        )}
      </AnimatePresence>
    </>
  )
}
