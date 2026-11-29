import { useState, useRef, useEffect } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence, useScroll, useMotionValueEvent } from 'framer-motion'
import {
  LayoutDashboard,
  FolderKanban,
  ListTodo,
  Film,
  Settings,
  Sun,
  Moon,
  LogOut,
  StickyNote,
  UserRound,
  ChevronDown,
  Sparkles,
  PictureInPicture2,
  Wrench,
  Bell,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { useStopwatch } from '../../contexts/StopwatchContext'
import { cn, formatDuration } from '../../lib/utils'
import BrandMark from './BrandMark'
import RollingDigits from './RollingDigits'

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban, end: false },
  { to: '/tasks', label: 'Tasks', icon: ListTodo, end: false },
  { to: '/reminders', label: 'Reminders', icon: Bell, end: false },
  { to: '/notes', label: 'Notes', icon: StickyNote, end: false },
  { to: '/media', label: 'Media', icon: Film, end: false },
  { to: '/assistant', label: 'Assistant', icon: Sparkles, end: false },
  { to: '/tools', label: 'Tools', icon: Wrench, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
]
const PROFILE_ITEM = { to: '/profile', label: 'Profile', icon: UserRound, end: false }

const TILE =
  'flex flex-col items-center justify-center gap-2 h-[5.25rem] rounded-[1.25rem] text-[13px] font-medium whitespace-nowrap transition-colors'

// One spring drives every island morph, like the iPhone's Dynamic Island.
const SPRING = { type: 'spring', stiffness: 420, damping: 34, mass: 0.9 }

// Expanded panel: fades in, then the tiles pop in one after another.
const panelVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.03, delayChildren: 0.04 } },
  exit: { opacity: 0, filter: 'blur(6px)', transition: { duration: 0.12 } },
}
const tileVariants = {
  hidden: { opacity: 0, scale: 0.8, y: -8, filter: 'blur(6px)' },
  show: { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)', transition: SPRING },
}

function sectionFor(pathname) {
  return (
    [...NAV_ITEMS, PROFILE_ITEM].find((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to))) ||
    NAV_ITEMS[0]
  )
}

function Avatar({ url, name, className }) {
  return (
    <span
      className={cn(
        'flex items-center justify-center w-9 h-9 rounded-full overflow-hidden shrink-0 bg-gradient-to-b from-blue-400 to-blue-600 text-white text-sm font-semibold',
        className
      )}
    >
      {url ? <img src={url} alt="" className="w-full h-full object-cover" /> : name.charAt(0).toUpperCase()}
    </span>
  )
}

/** Live activity: the stopwatch rides along in the island while it holds time. */
function LiveTimer() {
  const { elapsed, running } = useStopwatch()
  if (!running && elapsed === 0) return null
  return (
    <motion.span
      layout="position"
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={SPRING}
      className="flex items-center gap-1.5 pl-2.5 border-l border-line text-[13px] font-semibold"
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', running ? 'bg-[#ff9f0a] animate-pulse' : 'bg-slate-400')} />
      <RollingDigits value={formatDuration(elapsed)} />
      <span className="sr-only">
        Timer {running ? 'running' : 'paused'}: {formatDuration(elapsed)}
      </span>
    </motion.span>
  )
}

/**
 * AppNav - Floating navigation island, centered at the top of every page.
 *
 * Collapsed it is a Liquid Glass pill showing the current section and, while
 * the stopwatch holds time, a live timer. Tapping it morphs the pill into a
 * Control Center style panel with the sections, Mini mode (pop-out widget),
 * profile, theme switch and sign out. While scrolling down the pill tucks its label away and it returns
 * on scroll up. Escape, the scrim, a scroll or picking a destination close it.
 */
export default function AppNav() {
  const { user, signOut } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const [open, setOpen] = useState(false)
  const [compact, setCompact] = useState(false)
  const toggleRef = useRef(null)
  const { scrollY } = useScroll()

  const fullName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'
  const avatarUrl = user?.user_metadata?.avatar_url
  const section = sectionFor(pathname)
  const ThemeIcon = theme === 'dark' ? Moon : Sun
  const themeAction = `${theme === 'dark' ? 'Dark' : 'Light'} mode is on. Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`

  useMotionValueEvent(scrollY, 'change', (y) => {
    const dy = y - (scrollY.getPrevious() ?? 0)
    if (Math.abs(dy) < 3) return
    setCompact(y > 80 && dy > 0)
    if (open) setOpen(false)
  })

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => setOpen(false)

  // Pop the stopwatch and note pad out into a small always-handy window.
  const openMiniMode = () => {
    const targetUrl = `${window.location.origin}/mini-widget`
    const popup = window.open(
      targetUrl,
      'planning-mini',
      'width=360,height=540,popup=1,resizable=yes,scrollbars=yes'
    )
    if (popup) {
      popup.focus()
    } else {
      // Fallback if browser blocks pop-ups or on mobile devices
      navigate('/mini-widget')
    }
    close()
  }

  const handleLogout = async () => {
    await signOut()
    close()
    navigate('/login')
  }

  const showLabel = open || !compact

  return (
    <>
      {/* Scrim behind the expanded island */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={close}
            aria-hidden="true"
            className="fixed inset-0 z-40 bg-black/10 dark:bg-black/40 backdrop-blur-[3px]"
          />
        )}
      </AnimatePresence>

      <motion.div
        initial={{ y: -32, opacity: 0, scale: 0.85 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        transition={{ ...SPRING, delay: 0.05 }}
        className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pointer-events-none"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
      >
        <motion.nav
          layout
          transition={SPRING}
          aria-label="Main"
          style={{ borderRadius: open ? 30 : 24 }}
          className={cn(
            'glass pointer-events-auto overflow-hidden text-slate-900 dark:text-white',
            open ? 'w-full max-w-[34rem]' : 'w-auto'
          )}
        >
          <motion.button
            ref={toggleRef}
            layout="position"
            transition={SPRING}
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="island-panel"
            aria-label={open ? 'Close navigation' : `${section.label}. Open navigation`}
            className="flex items-center gap-2.5 w-full h-12 pl-2 pr-3.5 rounded-[inherit] text-left"
          >
            <BrandMark className="w-8 h-8" />
            <AnimatePresence mode="popLayout" initial={false}>
              {showLabel && (
                <motion.span
                  key={open ? 'brand' : section.label}
                  initial={{ opacity: 0, y: 10, filter: 'blur(4px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -10, filter: 'blur(4px)' }}
                  transition={SPRING}
                  className="text-[15px] font-semibold whitespace-nowrap"
                >
                  {open ? 'Planning' : section.label}
                </motion.span>
              )}
            </AnimatePresence>
            <LiveTimer />
            <motion.span
              animate={{ rotate: open ? 180 : 0 }}
              transition={SPRING}
              className="ml-auto pl-1 text-slate-500 dark:text-slate-400"
            >
              <ChevronDown className="w-4 h-4" />
            </motion.span>
          </motion.button>

          <AnimatePresence initial={false}>
            {open && (
              <motion.div
                key="panel"
                id="island-panel"
                layout="position"
                variants={panelVariants}
                initial="hidden"
                animate="show"
                exit="exit"
                className="px-3 pb-3"
              >
                <ul className="grid grid-cols-3 gap-2">
                  {NAV_ITEMS.map((item) => (
                    <motion.li key={item.to} variants={tileVariants}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        onClick={close}
                        className={({ isActive }) =>
                          cn(
                            TILE,
                            isActive
                              ? 'bg-blue-600 text-white shadow-neon'
                              : 'bg-ink/[0.06] text-slate-800 dark:text-slate-100 hover:bg-ink/10'
                          )
                        }
                      >
                        <item.icon strokeWidth={1.75} className="w-6 h-6" />
                        {item.label}
                      </NavLink>
                    </motion.li>
                  ))}
                  <motion.li variants={tileVariants}>
                    <button
                      onClick={openMiniMode}
                      title="Open the stopwatch and quick note in a small window"
                      className={cn(TILE, 'w-full bg-ink/[0.06] text-slate-800 dark:text-slate-100 hover:bg-ink/10')}
                    >
                      <PictureInPicture2 strokeWidth={1.75} className="w-6 h-6" />
                      Mini mode
                    </button>
                  </motion.li>
                </ul>

                <motion.div variants={tileVariants} className="mt-2 flex items-center gap-1 p-1.5 rounded-[1.25rem] bg-ink/[0.06]">
                  <NavLink
                    to={PROFILE_ITEM.to}
                    onClick={close}
                    className="flex items-center gap-3 flex-1 min-w-0 p-1 pr-2 rounded-2xl hover:bg-ink/5 transition-colors"
                  >
                    <Avatar url={avatarUrl} name={fullName} />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold truncate">{fullName}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">{user?.email}</span>
                    </span>
                  </NavLink>
                  <button
                    onClick={toggleTheme}
                    aria-label={themeAction}
                    title={themeAction}
                    className="flex items-center justify-center w-10 h-10 rounded-full shrink-0 hover:bg-ink/10"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={theme}
                        initial={{ rotate: -90, scale: 0.4, opacity: 0 }}
                        animate={{ rotate: 0, scale: 1, opacity: 1 }}
                        exit={{ rotate: 90, scale: 0.4, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                      >
                        <ThemeIcon className="w-[18px] h-[18px]" />
                      </motion.span>
                    </AnimatePresence>
                  </button>
                  <button
                    onClick={handleLogout}
                    aria-label="Sign out"
                    title="Sign out"
                    className="flex items-center justify-center w-10 h-10 rounded-full shrink-0 text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  >
                    <LogOut className="w-[18px] h-[18px]" />
                  </button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.nav>
      </motion.div>
    </>
  )
}
