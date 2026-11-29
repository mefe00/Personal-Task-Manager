import { useEffect, useMemo } from 'react'
import { motion, animate, useMotionValue, useTransform, useReducedMotion } from 'framer-motion'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts'
import { Link } from 'react-router-dom'
import { useProjects } from '../hooks/useProjects'
import { useTasks } from '../hooks/useTasks'
import { useTimeLogs } from '../hooks/useTimeLogs'
import Stopwatch from '../components/ui/Stopwatch'
import WeatherCard from '../components/dashboard/WeatherCard'
import NewsCard from '../components/dashboard/NewsCard'
import MailCard from '../components/dashboard/MailCard'
import DayRuler from '../components/dashboard/DayRuler'
import { useAuth } from '../contexts/AuthContext'
import { useTheme } from '../contexts/ThemeContext'
import { cn } from '../lib/utils'

const PIE_COLORS = ['#34c759', '#0a84ff']
const ACCENT = '#0a84ff'
const SUCCESS = '#34c759'

const tooltipStyle = {
  backgroundColor: 'rgba(30, 30, 32, 0.92)',
  border: 'none',
  borderRadius: '12px',
  color: '#f5f5f7',
  fontSize: '13px',
  boxShadow: '0 12px 32px -12px rgba(0, 0, 0, 0.5)',
}

// Page-load choreography: sections rise out of a blur one after another.
const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } },
}
const rise = {
  hidden: { opacity: 0, y: 28, scale: 0.98, filter: 'blur(10px)' },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: 'blur(0px)',
    transitionEnd: { filter: 'none' },
    transition: { type: 'spring', stiffness: 200, damping: 26, staggerChildren: 0.05 },
  },
}
const slideIn = {
  hidden: { opacity: 0, x: -12 },
  show: { opacity: 1, x: 0, transition: { type: 'spring', stiffness: 300, damping: 28 } },
}

/** Counts up from zero to `value` (instant when the user prefers reduced motion). */
function CountUp({ value }) {
  const reduce = useReducedMotion()
  const mv = useMotionValue(reduce ? value : 0)
  const rounded = useTransform(mv, (v) => Math.round(v))
  useEffect(() => {
    if (reduce) {
      mv.set(value)
      return
    }
    const controls = animate(mv, value, { duration: 1.2, ease: [0.16, 1, 0.3, 1] })
    return () => controls.stop()
  }, [mv, value, reduce])
  return <motion.span>{rounded}</motion.span>
}

function greetingFor(hour) {
  if (hour < 5) return 'Working late'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/**
 * Dashboard - Analytics overview with task density charts.
 * Shows:
 * - Total active projects
 * - Tasks completed this week vs last week
 * - Task density bar chart (last 7 days)
 * - Task status pie chart
 * - Today's Agenda (tasks due today, ordered by time_slot)
 */
export default function Dashboard() {
  const { user } = useAuth()
  const { theme } = useTheme()
  const { projects, loading: projectsLoading } = useProjects()
  const { tasks, loading: tasksLoading } = useTasks()
  const { logs, loading: logsLoading } = useTimeLogs()

  // ============================================================
  // Monthly hours worked (from time_logs)
  // ============================================================
  const monthlyHours = useMemo(() => {
    const now = new Date()
    const year = now.getFullYear()
    const month = now.getMonth()

    // One bucket per day of the current month
    const map = {}
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    for (let d = 1; d <= daysInMonth; d++) {
      map[d] = { name: String(d), hours: 0 }
    }

    logs.forEach((log) => {
      if (!log.logged_date) return
      const date = new Date(log.logged_date + 'T00:00:00')
      if (date.getFullYear() === year && date.getMonth() === month) {
        const day = date.getDate()
        if (map[day]) {
          map[day].hours += (log.duration_seconds || 0) / 3600
        }
      }
    })

    return Object.values(map).map((entry) => ({
      ...entry,
      hours: Math.round(entry.hours * 100) / 100,
    }))
  }, [logs])


  // ============================================================
  // Derived analytics
  // ============================================================

  const analytics = useMemo(() => {
    const now = new Date()

    // --- Active projects count ---
    const activeProjects = projects.filter((p) => p.status === 'active').length

    // --- Date helpers ---
    const startOfToday = new Date(now)
    startOfToday.setHours(0, 0, 0, 0)

    const startOfThisWeek = new Date(now)
    const day = startOfThisWeek.getDay()
    const diff = startOfThisWeek.getDate() - day + (day === 0 ? -6 : 1)
    startOfThisWeek.setDate(diff)
    startOfThisWeek.setHours(0, 0, 0, 0)

    const startOfLastWeek = new Date(startOfThisWeek)
    startOfLastWeek.setDate(startOfLastWeek.getDate() - 7)

    const endOfLastWeek = new Date(startOfThisWeek)
    endOfLastWeek.setMilliseconds(-1)

    // --- Tasks completed this week vs last week ---
    let completedThisWeek = 0
    let completedLastWeek = 0

    // --- Task density per day (last 7 days) ---
    const densityMap = {}
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(d.getDate() - i)
      const key = d.toLocaleDateString('en-US', { weekday: 'short' })
      densityMap[key] = { name: key, completed: 0, created: 0 }
    }

    // --- Today's agenda ---
    const todaysAgenda = []

    tasks.forEach((task) => {
      // Completed counts
      if (task.status) {
        const completedAt = task.updated_at ? new Date(task.updated_at) : null
        if (completedAt) {
          if (completedAt >= startOfThisWeek) {
            completedThisWeek++
          } else if (completedAt >= startOfLastWeek && completedAt <= endOfLastWeek) {
            completedLastWeek++
          }
        }
      }

      // Density: count by created_at date
      if (task.created_at) {
        const created = new Date(task.created_at)
        const dayKey = created.toLocaleDateString('en-US', { weekday: 'short' })
        if (densityMap[dayKey]) {
          densityMap[dayKey].created++
        }
        // Count completed on that day
        if (task.status && task.updated_at) {
          const updated = new Date(task.updated_at)
          const updatedKey = updated.toLocaleDateString('en-US', { weekday: 'short' })
          if (densityMap[updatedKey]) {
            densityMap[updatedKey].completed++
          }
        }
      }

      // Today's agenda: due today, ordered by time_slot
      if (task.due_date) {
        const due = new Date(task.due_date + 'T00:00:00')
        if (due.toDateString() === now.toDateString()) {
          todaysAgenda.push(task)
        }
      }
    })

    // Sort agenda by time_slot (nulls last)
    todaysAgenda.sort((a, b) => {
      if (!a.time_slot) return 1
      if (!b.time_slot) return -1
      return a.time_slot.localeCompare(b.time_slot)
    })

    // --- Status pie data ---
    const totalTasks = tasks.length
    const completedTasks = tasks.filter((t) => t.status).length
    const pendingTasks = totalTasks - completedTasks

    const pieData = [
      { name: 'Completed', value: completedTasks },
      { name: 'Pending', value: pendingTasks },
    ]

    return {
      activeProjects,
      completedThisWeek,
      completedLastWeek,
      densityData: Object.values(densityMap),
      pieData,
      todaysAgenda,
      totalTasks,
      completedTasks,
      pendingTasks,
    }
  }, [projects, tasks])

  const loading = projectsLoading || tasksLoading || logsLoading

  const now = new Date()
  const firstName = (user?.user_metadata?.full_name || user?.email?.split('@')[0] || '').split(' ')[0]
  const dueCount = analytics.todaysAgenda.length
  const openToday = analytics.todaysAgenda.filter((t) => !t.status).length
  const projectName = (id) => projects.find((p) => p.id === id)?.name

  // Chart chrome follows the active theme
  const axisColor = theme === 'dark' ? '#8e8e93' : '#6e6e73'
  const gridColor = theme === 'dark' ? 'rgba(245,245,247,0.08)' : 'rgba(29,29,31,0.07)'
  const axisTick = { fill: axisColor, fontSize: 12 }
  const barCursor = { fill: theme === 'dark' ? 'rgba(245,245,247,0.05)' : 'rgba(29,29,31,0.04)', radius: 8 }

  const stats = [
    { label: 'Active projects', value: analytics.activeProjects },
    {
      label: 'Completed this week',
      value: analytics.completedThisWeek,
      note: `${analytics.completedLastWeek} last week`,
    },
    {
      label: 'Total tasks',
      value: analytics.totalTasks,
      note: `${analytics.completedTasks} done, ${analytics.pendingTasks} open`,
    },
    { label: 'Due today', value: dueCount, note: dueCount ? `${openToday} still open` : null },
  ]

  // ============================================================
  // Render
  // ============================================================

  return (
    <div>
      {/* ===== Hero: today on a 24-hour scale ===== */}
      <motion.section variants={stagger} initial="hidden" animate="show" className="mb-10">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 sm:gap-8">
          <div>
            <motion.p variants={rise} className="text-sm font-semibold text-blue-600 dark:text-blue-400 mb-2">
              {now.toLocaleDateString('en-US', { weekday: 'long' })}
            </motion.p>
            <motion.h1 variants={rise} className="text-[clamp(2.75rem,8vw,4.75rem)] leading-[0.95] text-slate-900 dark:text-white">
              {now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
            </motion.h1>
          </div>
          <motion.p variants={rise} className="text-[15px] text-slate-600 dark:text-slate-300 sm:text-right sm:max-w-xs">
            {greetingFor(now.getHours())}
            {firstName ? `, ${firstName}` : ''}.{' '}
            {loading
              ? ''
              : openToday
                ? `${openToday} ${openToday === 1 ? 'task' : 'tasks'} left for today.`
                : 'Nothing left for today.'}
          </motion.p>
        </div>
        <motion.div variants={rise}>
          <DayRuler tasks={analytics.todaysAgenda} />
        </motion.div>
      </motion.section>

      {/* Loading state */}
      {loading && (
        <div className="flex items-center justify-center py-20">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
            className="w-8 h-8 rounded-full border-[3px] border-blue-500/20 border-t-blue-500"
          />
        </div>
      )}

      {!loading && (
        <motion.div variants={stagger} initial="hidden" animate="show">
          {/* ===== Readout strip ===== */}
          <motion.section variants={rise} className="panel rounded-3xl grid grid-cols-2 md:grid-cols-4 mb-6 overflow-hidden" aria-label="Summary">
            {stats.map((stat, i) => (
              <div
                key={stat.label}
                className={cn(
                  'p-4 sm:p-6 min-w-0',
                  i % 2 === 1 && 'border-l border-line',
                  i >= 2 && 'border-t border-line md:border-t-0',
                  i === 2 && 'md:border-l'
                )}
              >
                <p className="text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">{stat.label}</p>
                <p className="mt-2 text-3xl sm:text-[2.75rem] leading-none font-display font-bold text-slate-900 dark:text-white">
                  <CountUp value={stat.value} />
                </p>
                {stat.note && (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{stat.note}</p>
                )}
              </div>
            ))}
          </motion.section>

          {/* ===== Agenda + news, live instruments ===== */}
          <motion.div variants={rise} className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="lg:col-span-2 flex flex-col gap-6 min-w-0">
              <section className="flex-1 panel rounded-3xl p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-4 mb-2">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">Today&apos;s agenda</h2>
                  <Link to="/tasks" className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline">
                    All tasks
                  </Link>
                </div>

                {dueCount === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-slate-600 dark:text-slate-300">Nothing is due today.</p>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Give a task today&apos;s date and a time slot to see it on the timeline.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {analytics.todaysAgenda.map((task) => (
                      <motion.li
                        key={task.id}
                        variants={slideIn}
                        className={cn('flex items-center gap-3 sm:gap-4 py-3', task.status && 'opacity-60')}
                      >
                        <span className="w-12 shrink-0 text-sm font-semibold font-display text-slate-900 dark:text-white">
                          {task.time_slot ? task.time_slot.slice(0, 5) : '—'}
                        </span>
                        <span
                          className={cn('w-2 h-2 rounded-full shrink-0', task.status ? 'bg-neon-green' : 'bg-blue-500')}
                          aria-label={task.status ? 'Done' : 'Open'}
                        />
                        <span
                          className={cn(
                            'flex-1 min-w-0 truncate text-[15px] text-slate-800 dark:text-slate-100',
                            task.status && 'line-through text-slate-500 dark:text-slate-400'
                          )}
                        >
                          {task.title}
                        </span>
                        {task.project_id && (
                          <span className="hidden sm:inline max-w-[10rem] truncate px-2 py-0.5 rounded-md border border-line bg-well text-xs font-medium text-slate-600 dark:text-slate-300">
                            {projectName(task.project_id) || 'Project'}
                          </span>
                        )}
                      </motion.li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Recent Emails (Last 5 Days) */}
              <MailCard />

              {/* News: a compact card that opens into the full feed */}
              <NewsCard />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-6 content-start">
              <Stopwatch />
              <WeatherCard />
            </div>
          </motion.div>

          {/* ===== Charts Row ===== */}
          <motion.div variants={rise} className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <section className="lg:col-span-2 panel rounded-3xl p-5 sm:p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
                Task activity, last 7 days
              </h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.densityData} barGap={4}>
                    <CartesianGrid vertical={false} stroke={gridColor} />
                    <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} width={28} />
                    <Tooltip contentStyle={tooltipStyle} cursor={barCursor} />
                    <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
                    <Bar dataKey="created" name="Created" fill={ACCENT} radius={[6, 6, 6, 6]} maxBarSize={22} />
                    <Bar dataKey="completed" name="Completed" fill={SUCCESS} radius={[6, 6, 6, 6]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="panel rounded-3xl p-5 sm:p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">Task status</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={80}
                      paddingAngle={3}
                      cornerRadius={8}
                      stroke="none"
                      dataKey="value"
                    >
                      {analytics.pieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: '#f5f5f7' }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </section>
          </motion.div>

          {/* ===== Monthly Hours Worked ===== */}
          <motion.section variants={rise} className="panel rounded-3xl p-5 sm:p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">Hours worked this month</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyHours} barGap={4}>
                  <CartesianGrid vertical={false} stroke={gridColor} />
                  <XAxis
                    dataKey="name"
                    tick={{ ...axisTick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={8}
                  />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} width={28} />
                  <Tooltip
                    formatter={(value) => [`${value} hrs`, 'Worked']}
                    contentStyle={tooltipStyle}
                    cursor={barCursor}
                  />
                  <Bar dataKey="hours" name="Hours" fill={ACCENT} radius={[5, 5, 5, 5]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </motion.section>
        </motion.div>
      )}
    </div>
  )
}
