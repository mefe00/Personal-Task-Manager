import { motion } from 'framer-motion'
import BrandMark from '../ui/BrandMark'

function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark />
      <span className="text-[17px] font-semibold font-display tracking-tight text-slate-900 dark:text-white">Planning</span>
    </div>
  )
}

/**
 * AuthShell - Shared layout for the sign-in and registration pages.
 * Desktop: brand statement on the left, form on the right. Mobile: the form
 * alone with the wordmark above it.
 */
export default function AuthShell({ title, subtitle, error, children, footer }) {
  return (
    <div className="canvas min-h-screen lg:grid lg:grid-cols-[1.1fr_1fr]">
      <aside className="hidden lg:flex flex-col justify-between p-12 xl:p-16 border-r border-line">
        <Wordmark />
        <div className="max-w-lg">
          <p className="text-[clamp(2.75rem,4.2vw,4rem)] font-display font-semibold leading-[0.95] tracking-tight text-slate-900 dark:text-white">
            Plan the work. Track the hours.
          </p>
          <div className="ruler-ticks mt-10 h-10 border-b border-r border-ink/40" aria-hidden="true" />
          <p className="mt-8 max-w-md text-slate-600 dark:text-slate-300">
            Nested task trees, Kanban boards, a time tracker and shared projects for the hardware,
            firmware and web work you run.
          </p>
        </div>
      </aside>

      <main className="min-h-screen lg:min-h-0 flex flex-col justify-center px-4 py-12 sm:px-8">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="w-full max-w-sm mx-auto"
        >
          <div className="lg:hidden mb-12">
            <Wordmark />
          </div>
          <h1 className="text-3xl sm:text-4xl text-slate-900 dark:text-white">{title}</h1>
          <p className="mt-2 mb-8 text-slate-600 dark:text-slate-300">{subtitle}</p>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {children}

          <p className="mt-8 text-sm text-slate-600 dark:text-slate-300">{footer}</p>
        </motion.div>
      </main>
    </div>
  )
}

/** Labelled text input used by the auth forms. */
export function AuthField({ label, hint, ...props }) {
  return (
    <label className="block">
      <span className="block mb-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">{label}</span>
      <input
        {...props}
        className="w-full h-11 px-3.5 rounded-xl bg-field border border-line text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 transition-shadow"
      />
      {hint && <span className="block mt-1.5 text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  )
}

/** Primary submit button with a spinner while the request runs. */
export function AuthSubmit({ loading, children }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="w-full flex items-center justify-center gap-2 h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-neon transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {loading ? (
        <span className="w-5 h-5 rounded-full border-2 border-white/30 border-t-white animate-spin" aria-label="Working" />
      ) : (
        children
      )}
    </button>
  )
}
