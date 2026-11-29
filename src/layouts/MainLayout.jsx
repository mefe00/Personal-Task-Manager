import { Outlet, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import AppNav from '../components/ui/AppNav'
import QuickNotes from '../components/ui/QuickNotes'
import VoiceCommand from '../components/ui/VoiceCommand'
import { useEmailNotifications } from '../hooks/useEmailNotifications'
import { useReminderNotifications } from '../hooks/useReminders'

/**
 * MainLayout - Application shell.
 * Navigation is a floating island centered at the top (AppNav), so content
 * is only offset by its height. Pages arrive with a soft blur-and-rise spring
 * on route change. The Quick Notes scratchpad (floating button + modal) and
 * the incoming email notifications are global.
 *
 * The page background comes from the `.canvas` class, which layers the color
 * wash published by the theme system (`--app-bg`, `--app-bg-image`) over the
 * system gray canvas, so the time-of-day presets from Settings still apply.
 */
export default function MainLayout() {
  const location = useLocation()
  useEmailNotifications()
  useReminderNotifications()

  return (
    <div className="canvas min-h-screen">
      <AppNav />
      <QuickNotes />
      <VoiceCommand />

      <main>
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-[calc(6.5rem_+_env(safe-area-inset-top))] pb-28">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 18, scale: 0.985, filter: 'blur(8px)' }}
              // transitionEnd drops the filter so fixed-position modals inside
              // the page keep the viewport as their containing block.
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
              exit={{ opacity: 0, y: -10, filter: 'blur(6px)', transition: { duration: 0.15 } }}
              transition={{ type: 'spring', stiffness: 260, damping: 30, mass: 0.8 }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  )
}
