import { motion } from 'framer-motion'
import { cn } from '../../lib/utils'

/**
 * ActivePill - The sliding thumb of a segmented control or filter row.
 * Render it inside the active button (which needs `relative isolate`); every
 * button that renders a pill with the same `layoutId` hands it to the next
 * one with a spring, like an iOS segmented control.
 */
export default function ActivePill({ layoutId, className }) {
  return (
    <motion.span
      layoutId={layoutId}
      transition={{ type: 'spring', stiffness: 500, damping: 38 }}
      className={cn('absolute inset-0 -z-10 rounded-[inherit] panel', className)}
      aria-hidden="true"
    />
  )
}
