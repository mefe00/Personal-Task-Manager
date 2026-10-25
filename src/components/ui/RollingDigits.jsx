import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '../../lib/utils'

/**
 * RollingDigits - Renders a short numeric string (e.g. "01:24:09") where each
 * character that changes rolls in from above, like iOS numeric text
 * transitions. Purely visual: pair it with an accessible label.
 */
export default function RollingDigits({ value, className }) {
  return (
    <span className={cn('inline-flex tabular-nums', className)} aria-hidden="true">
      {String(value)
        .split('')
        .map((ch, i) => (
          <span key={i} className="relative inline-flex overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={ch}
                initial={{ y: '-75%', opacity: 0, filter: 'blur(3px)' }}
                animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
                exit={{ y: '75%', opacity: 0, filter: 'blur(3px)' }}
                transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                className="inline-block"
              >
                {ch}
              </motion.span>
            </AnimatePresence>
          </span>
        ))}
    </span>
  )
}
