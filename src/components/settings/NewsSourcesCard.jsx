import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Rss, Plus, X, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { usePreferences } from '../../contexts/PreferencesContext'
import { fetchFeed } from '../../lib/rss'

const MAX_FEEDS = 10

/**
 * NewsSourcesCard - Custom RSS/Atom feeds for the dashboard news feed.
 * A feed is checked through the RSS-to-JSON proxy before it is saved to
 * `user_preferences.news_sources` as { url, title }.
 */
export default function NewsSourcesCard() {
  const { preferences, updatePreferences } = usePreferences()
  const feeds = Array.isArray(preferences?.news_sources) ? preferences.news_sources.filter((f) => f?.url) : []
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)

  const addFeed = async (e) => {
    e.preventDefault()
    const value = url.trim()
    if (!/^https?:\/\/\S+$/i.test(value)) {
      toast.error('Enter a feed URL that starts with http:// or https://')
      return
    }
    if (feeds.some((f) => f.url === value)) {
      toast.error('That feed is already in your list')
      return
    }

    setAdding(true)
    try {
      const data = await fetchFeed(value)
      const title = data.feed?.title?.trim() || new URL(value).hostname
      const { error } = await updatePreferences({ news_sources: [...feeds, { url: value, title }] })
      if (error) throw new Error(error.message || String(error))
      setUrl('')
      toast.success(`Added ${title}`)
    } catch (err) {
      toast.error(`Could not add the feed: ${err.message}`)
    } finally {
      setAdding(false)
    }
  }

  const removeFeed = async (feed) => {
    const { error } = await updatePreferences({ news_sources: feeds.filter((f) => f.url !== feed.url) })
    if (error) toast.error(`Could not remove the feed: ${error.message || error}`)
    else toast.success(`Removed ${feed.title}`)
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.25 }}
      className="panel rounded-2xl p-6"
    >
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-[#ff9500]/15 text-[#ff9500]">
          <Rss className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">News sources</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Add RSS or Atom feeds to the dashboard news feed ({feeds.length}/{MAX_FEEDS}).
          </p>
        </div>
      </div>

      {feeds.length === 0 ? (
        <p className="mb-4 p-4 rounded-xl bg-well border border-line text-sm text-slate-500 dark:text-slate-400">
          No custom feeds yet. The feed shows Hacker News, DEV, Spaceflight News and Wikipedia.
        </p>
      ) : (
        <ul className="mb-4 rounded-xl border border-line divide-y divide-line overflow-hidden">
          <AnimatePresence initial={false}>
            {feeds.map((feed) => (
              <motion.li
                key={feed.url}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="flex items-center gap-3 px-4 py-3 bg-well"
              >
                <Rss className="w-4 h-4 shrink-0 text-[#ff9500]" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{feed.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{feed.url}</p>
                </div>
                <button
                  type="button"
                  onClick={() => removeFeed(feed)}
                  aria-label={`Remove ${feed.title}`}
                  className="grid place-items-center w-8 h-8 shrink-0 rounded-full text-slate-500 hover:text-red-500 hover:bg-red-500/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <form onSubmit={addFeed} className="flex flex-col sm:flex-row gap-3">
        <label htmlFor="feed-url" className="sr-only">
          Feed URL
        </label>
        <input
          id="feed-url"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/feed.xml"
          disabled={feeds.length >= MAX_FEEDS}
          className="flex-1 px-4 py-3 rounded-xl bg-field border border-line text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={adding || !url.trim() || feeds.length >= MAX_FEEDS}
          className="flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-neon transition-all disabled:opacity-50"
        >
          {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          Add feed
        </button>
      </form>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
        The 10 latest items of each feed are shown. Feeds that cannot be read from the browser directly go
        through the free rss2json.com service.
      </p>
    </motion.section>
  )
}
