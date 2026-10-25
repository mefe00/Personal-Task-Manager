import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { cn } from '../../lib/utils'

const LABEL_HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24]

const toPct = (minutes) => (minutes / 1440) * 100
const SWEEP = { type: 'spring', stiffness: 60, damping: 18, delay: 0.25 }
const hhmm = (date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

/**
 * DayRuler - The dashboard hero: today drawn as a 24-hour measuring scale.
 * The elapsed part of the day is shaded, a cursor marks the current time and
 * every task due today with a time slot sits on the scale at its slot.
 */
export default function DayRuler({ tasks }) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(id)
  }, [])

  const nowPct = toPct(now.getHours() * 60 + now.getMinutes())
  const marks = tasks
    .filter((t) => t.time_slot)
    .map((t) => {
      const [h, m] = t.time_slot.split(':').map(Number)
      return { ...t, pct: toPct(h * 60 + m) }
    })

  return (
    <figure
      className="select-none pt-8"
      aria-label={`Today's timeline. It is ${hhmm(now)}; ${marks.length} scheduled ${marks.length === 1 ? 'task' : 'tasks'}.`}
    >
      <div className="relative h-14 border-b border-r border-ink/40">
        {/* Elapsed part of the day */}
        <motion.div
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-blue-500/[0.02] to-blue-500/[0.12]"
          initial={{ width: '0%' }}
          animate={{ width: `${nowPct}%` }}
          transition={SWEEP}
        />

        {/* Scale ticks: 6 h, 1 h and 15 min */}
        <div className="ruler-ticks absolute inset-0" />

        {/* Scheduled tasks */}
        {marks.map((t, i) => (
          <motion.span
            key={t.id}
            title={`${t.time_slot.slice(0, 5)}  ${t.title}`}
            initial={{ scale: 0, x: '-50%' }}
            animate={{ scale: 1, x: '-50%' }}
            whileHover={{ scale: 1.5 }}
            transition={{ type: 'spring', stiffness: 500, damping: 20, delay: 0.5 + i * 0.07 }}
            className={cn(
              'absolute top-1 w-3 h-3 rounded-full ring-[3px] ring-[var(--canvas)]',
              t.status ? 'bg-neon-green' : 'bg-slate-900 dark:bg-white'
            )}
            style={{ left: `${t.pct}%` }}
          />
        ))}

        {/* Current time cursor */}
        <motion.div
          className="absolute -top-1 bottom-0 w-0.5 -ml-px bg-blue-600 dark:bg-blue-400"
          initial={{ left: '0%' }}
          animate={{ left: `${nowPct}%` }}
          transition={SWEEP}
        >
          <span
            className={cn(
              'absolute bottom-full mb-1 px-2 py-0.5 rounded-full bg-blue-600 text-white text-xs font-semibold shadow-neon',
              nowPct < 5 ? 'left-0' : nowPct > 95 ? 'right-0' : 'left-1/2 -translate-x-1/2'
            )}
          >
            {hhmm(now)}
          </span>
        </motion.div>
      </div>

      {/* Hour labels (every 6 h on phones, every 3 h from sm up) */}
      <div className="relative h-5 mt-2 text-[11px] font-medium text-slate-500 dark:text-slate-400" aria-hidden="true">
        {LABEL_HOURS.map((h) => (
          <span
            key={h}
            className={cn(
              'absolute',
              h % 6 !== 0 && 'hidden sm:block',
              h === 0 ? '' : h === 24 ? '-translate-x-full' : '-translate-x-1/2'
            )}
            style={{ left: `${(h / 24) * 100}%` }}
          >
            {String(h).padStart(2, '0')}
          </span>
        ))}
      </div>
    </figure>
  )
}
