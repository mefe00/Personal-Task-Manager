import { motion } from 'framer-motion'
import { Play, Pause, Square, RotateCcw } from 'lucide-react'
import toast from 'react-hot-toast'
import { useStopwatch } from '../../contexts/StopwatchContext'
import { cn, formatDuration as formatTime } from '../../lib/utils'
import RollingDigits from './RollingDigits'

/**
 * Stopwatch - Time-tracking card for the Dashboard.
 * Shows a live 00:00:00 timer with Play / Pause / Stop-Save controls.
 * When stopped, the elapsed time is saved to the `time_logs` table
 * for the current date.
 *
 * State lives in the global StopwatchContext so the timer keeps ticking
 * even when the user navigates away from the Dashboard.
 */
export default function Stopwatch() {
  const { elapsed, running, saving, toggle, reset, saveCurrent } = useStopwatch()

  const handleSave = async () => {
    const { error, seconds } = await saveCurrent()
    if (error) {
      toast.error(`Couldn't save time: ${error.message || error}`)
    } else if (seconds) {
      toast.success(`Saved ${formatTime(seconds)} to your log`)
    }
  }

  const [hh, mm, ss] = formatTime(elapsed).split(':')

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="panel rounded-3xl p-5 sm:p-6 flex flex-col"
    >
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Time tracker</h2>
        <span
          className={cn(
            'ml-auto inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium',
            running ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400' : 'bg-well text-slate-500 dark:text-slate-400'
          )}
        >
          <span className={cn('w-1.5 h-1.5 rounded-full', running ? 'bg-blue-500 animate-pulse' : 'bg-slate-400')} />
          {running ? 'Running' : elapsed > 0 ? 'Paused' : 'Idle'}
        </span>
      </div>

      {/* Readout: hours, minutes, seconds with the seconds set quieter */}
      <div
        className={cn(
          'my-6 flex items-baseline justify-center font-display font-semibold leading-none',
          running ? 'text-blue-600 dark:text-blue-400' : 'text-slate-900 dark:text-white'
        )}
        aria-live="off"
      >
        <RollingDigits value={`${hh}:${mm}`} className="text-5xl sm:text-6xl" />
        <RollingDigits value={`:${ss}`} className="ml-1 text-2xl sm:text-3xl opacity-50" />
        <span className="sr-only">{formatTime(elapsed)}</span>
      </div>

      <div className="flex items-center gap-2 mt-auto">
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={toggle}
          className={cn(
            'flex-1 flex items-center justify-center gap-2 h-11 rounded-xl font-semibold transition-colors',
            running
              ? 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200'
              : 'bg-blue-600 text-white hover:bg-blue-700 shadow-neon'
          )}
        >
          {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          {running ? 'Pause' : elapsed > 0 ? 'Resume' : 'Start'}
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={handleSave}
          disabled={saving || elapsed <= 0}
          className="flex-1 flex items-center justify-center gap-2 h-11 rounded-xl border border-line bg-field font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Stop and save to your time log"
        >
          <Square className="w-3.5 h-3.5" />
          {saving ? 'Saving…' : 'Save'}
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={reset}
          disabled={elapsed <= 0}
          aria-label="Reset stopwatch"
          title="Reset"
          className="flex items-center justify-center w-11 h-11 rounded-xl border border-line bg-field text-slate-500 dark:text-slate-400 hover:bg-ink/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <RotateCcw className="w-4 h-4" />
        </motion.button>
      </div>
    </motion.div>
  )
}
