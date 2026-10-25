import { cn } from '../../lib/utils'

/**
 * BrandMark - The Planning logo: three staggered schedule bars on an ink tile
 * (same drawing as public/favicon.svg).
 */
export default function BrandMark({ className }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cn('w-8 h-8 shrink-0', className)}>
      <rect width="64" height="64" rx="14" className="fill-slate-900 dark:fill-slate-100" />
      <rect x="13" y="17" width="26" height="8" rx="4" className="fill-slate-100 dark:fill-slate-900" />
      <rect x="23" y="28" width="28" height="8" rx="4" className="fill-blue-400 dark:fill-blue-600" />
      <rect x="13" y="39" width="18" height="8" rx="4" className="fill-slate-100 dark:fill-slate-900" />
    </svg>
  )
}
