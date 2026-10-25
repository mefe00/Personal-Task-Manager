import { motion } from 'framer-motion'

/** ToolCard - The panel every converter on the Tools page sits in. */
export default function ToolCard({ icon: Icon, tint, title, subtitle, children }) {
  return (
    <motion.section initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="panel rounded-2xl p-6">
      <div className="flex items-center gap-3 mb-5">
        <div className={`flex items-center justify-center w-10 h-10 rounded-xl ${tint}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>
      {children}
    </motion.section>
  )
}
