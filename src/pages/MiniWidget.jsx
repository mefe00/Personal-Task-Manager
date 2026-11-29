import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, X } from 'lucide-react'
import Stopwatch from '../components/ui/Stopwatch'
import { NotePad } from '../components/ui/QuickNotes'
import BrandMark from '../components/ui/BrandMark'
import { useEmailNotifications } from '../hooks/useEmailNotifications'
import { useReminderNotifications } from '../hooks/useReminders'

/**
 * MiniWidget - Minimal pop-out window (opened from the navigation island with
 * window.open or navigated directly). Shows only the stopwatch, the quick-note
 * pad and incoming notifications. Stopwatch state and the note draft live in
 * localStorage and follow the main window through the storage event, so both
 * stay in sync.
 */
export default function MiniWidget() {
  useEmailNotifications()
  useReminderNotifications()
  const isPopup = typeof window !== 'undefined' && Boolean(window.opener)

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
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Mini mode</span>
          <div className="ml-auto flex items-center gap-1.5">
            <Link
              to="/"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-ink/[0.06] hover:bg-ink/10 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
              title="Ana uygulamaya dön"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Ana Sayfa
            </Link>
            {isPopup && (
              <button
                type="button"
                onClick={() => window.close()}
                className="p-1.5 rounded-full bg-ink/[0.06] hover:bg-ink/10 text-slate-600 dark:text-slate-300"
                title="Pencereyi kapat"
                aria-label="Close Mini mode"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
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
