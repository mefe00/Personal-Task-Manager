import { useEffect } from 'react'
import { motion } from 'framer-motion'
import Stopwatch from '../components/ui/Stopwatch'
import { NotePad } from '../components/ui/QuickNotes'
import BrandMark from '../components/ui/BrandMark'
import { useEmailNotifications } from '../hooks/useEmailNotifications'

/**
 * MiniWidget - Minimal pop-out window (opened from the navigation island with
 * window.open). Shows only the stopwatch, the quick-note pad and incoming
 * notifications. Stopwatch state and the note draft live in localStorage and
 * follow the main window through the storage event, so both stay in sync.
 */
export default function MiniWidget() {
  useEmailNotifications()

  useEffect(() => {
    document.title = 'Planning mini'
  }, [])

  return (
    <div className="canvas min-h-screen px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 28 }}
        className="max-w-md mx-auto space-y-3"
      >
        <header className="flex items-center gap-2 px-1">
          <BrandMark className="w-7 h-7" />
          <span className="text-sm font-semibold text-slate-900 dark:text-white">Planning</span>
          <span className="ml-auto text-xs font-medium text-slate-500 dark:text-slate-400">Mini mode</span>
        </header>

        <Stopwatch />

        <section className="panel rounded-3xl p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-3">Quick note</h2>
          <NotePad rows={4} />
        </section>
      </motion.div>
    </div>
  )
}
