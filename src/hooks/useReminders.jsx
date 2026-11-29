/* eslint-disable react-refresh/only-export-components */
import { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import { motion } from 'framer-motion'
import { Bell, MapPin, Users, Clock, Check } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { REMINDERS_CHANGED_EVENT } from '../lib/voice'

export const REMINDER_CATEGORIES = [
  'Toplantı',
  'Buluşma',
  'Kişisel',
  'İş / Proje',
  'Lokasyon / Ziyaret',
  'Genel',
]

export const REMIND_BEFORE_OPTIONS = [
  { value: 0, label: 'Tam zamanında' },
  { value: 5, label: '5 dakika önce' },
  { value: 15, label: '15 dakika önce' },
  { value: 30, label: '30 dakika önce' },
  { value: 60, label: '1 saat önce' },
  { value: 1440, label: '1 gün önce' },
]

const NOTIF_PREFS_KEY = 'planning.reminders.notification.prefs'
const FIRED_NOTIFS_KEY = 'planning.reminders.fired'

export function getReminderNotificationPrefs() {
  try {
    return {
      inAppEnabled: true,
      browserEnabled: typeof Notification !== 'undefined' && Notification.permission === 'granted',
      ...JSON.parse(localStorage.getItem(NOTIF_PREFS_KEY) || '{}'),
    }
  } catch {
    return { inAppEnabled: true, browserEnabled: false }
  }
}

export function saveReminderNotificationPrefs(patch) {
  const next = { ...getReminderNotificationPrefs(), ...patch }
  try {
    localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  return next
}

function localStoreKey(userId) {
  return `planning.reminders.local.${userId}`
}

function readLocalReminders(userId) {
  if (!userId) return []
  try {
    return JSON.parse(localStorage.getItem(localStoreKey(userId)) || '[]')
  } catch {
    return []
  }
}

function writeLocalReminders(userId, items) {
  if (!userId) return
  try {
    localStorage.setItem(localStoreKey(userId), JSON.stringify(items))
  } catch {
    /* ignore */
  }
}

function sortReminders(list = []) {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return Number(a.status) - Number(b.status)
    const aKey = `${a.reminder_date || '9999-99-99'}T${a.reminder_time || '00:00'}`
    const bKey = `${b.reminder_date || '9999-99-99'}T${b.reminder_time || '00:00'}`
    return aKey.localeCompare(bKey)
  })
}

/**
 * useReminders - CRUD hook for manual and AI-created reminders.
 * Uses Supabase `public.reminders` table and transparently falls back to /
 * syncs with localStorage if the database table has not been migrated yet.
 */
export function useReminders() {
  const { user } = useAuth()
  const [reminders, setReminders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    if (!user) {
      setReminders([])
      setLoading(false)
      return
    }

    const localItems = readLocalReminders(user.id)
    const { data, error: dbErr } = await supabase
      .from('reminders')
      .select('*')
      .eq('user_id', user.id)
      .order('reminder_date', { ascending: true })
      .order('reminder_time', { ascending: true })

    if (dbErr) {
      // Fallback to local reminders if the Supabase table hasn't been created yet
      setReminders(sortReminders(localItems))
      setError(null)
      setLoading(false)
      return
    }

    const dbItems = data || []
    // Merge any local-only items that were created before migration
    const dbIds = new Set(dbItems.map((r) => r.id))
    const merged = [...dbItems, ...localItems.filter((l) => !dbIds.has(l.id))]
    setReminders(sortReminders(merged))
    setError(null)
    setLoading(false)
  }, [user])

  useEffect(() => {
    let mounted = true
    Promise.resolve().then(() => {
      if (mounted) load()
    })
    const onChanged = () => load()
    window.addEventListener(REMINDERS_CHANGED_EVENT, onChanged)
    return () => {
      mounted = false
      window.removeEventListener(REMINDERS_CHANGED_EVENT, onChanged)
    }
  }, [load])

  const createReminder = async (fields) => {
    if (!user) return { error: 'Not authenticated' }
    if (!fields.title?.trim()) return { error: 'Hatırlatıcı başlığı gerekli' }
    if (!fields.reminder_date) return { error: 'Tarih seçimi gerekli' }

    const row = {
      user_id: user.id,
      title: fields.title.trim(),
      description: fields.description?.trim() || null,
      reminder_date: fields.reminder_date,
      reminder_time: (fields.reminder_time || '09:00').slice(0, 5),
      location: fields.location?.trim() || null,
      people: fields.people?.trim() || null,
      category: fields.category?.trim() || 'Genel',
      remind_before_minutes: Number.isFinite(Number(fields.remind_before_minutes))
        ? Number(fields.remind_before_minutes)
        : 15,
      status: false,
    }

    const { data, error: dbErr } = await supabase.from('reminders').insert(row).select().single()
    if (!dbErr && data) {
      setReminders((prev) => sortReminders([data, ...prev]))
      window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
      return { data, error: null }
    }

    // Local fallback when table doesn't exist yet
    const localItem = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...row,
      created_at: new Date().toISOString(),
    }
    const nextLocal = [localItem, ...readLocalReminders(user.id)]
    writeLocalReminders(user.id, nextLocal)
    setReminders((prev) => sortReminders([localItem, ...prev]))
    window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
    return { data: localItem, error: null }
  }

  const updateReminder = async (id, updates) => {
    if (!user) return { error: 'Not authenticated' }
    if (!String(id).startsWith('local-')) {
      const { data, error: dbErr } = await supabase
        .from('reminders')
        .update(updates)
        .eq('id', id)
        .select()
        .single()
      if (!dbErr && data) {
        setReminders((prev) => sortReminders(prev.map((r) => (r.id === id ? data : r))))
        window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
        return { data, error: null }
      }
    }

    const localList = readLocalReminders(user.id).map((r) => (r.id === id ? { ...r, ...updates } : r))
    writeLocalReminders(user.id, localList)
    setReminders((prev) => sortReminders(prev.map((r) => (r.id === id ? { ...r, ...updates } : r))))
    window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
    return { data: { id, ...updates }, error: null }
  }

  const toggleReminder = async (id, status) => updateReminder(id, { status })

  const deleteReminder = async (id) => {
    if (!user) return { error: 'Not authenticated' }
    if (!String(id).startsWith('local-')) {
      await supabase.from('reminders').delete().eq('id', id)
    }
    const localList = readLocalReminders(user.id).filter((r) => r.id !== id)
    writeLocalReminders(user.id, localList)
    setReminders((prev) => prev.filter((r) => r.id !== id))
    window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
    return { error: null }
  }

  return {
    reminders,
    loading,
    error,
    refetch: load,
    createReminder,
    updateReminder,
    toggleReminder,
    deleteReminder,
  }
}

/** iOS-style Reminder Notification Banner */
function ReminderBanner({ t, reminder, onComplete }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -24, scale: 0.92 }}
      animate={t.visible ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: -16, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
      className="glass w-[min(92vw,25rem)] flex items-start gap-3 p-3.5 rounded-[1.4rem] text-left text-slate-900 dark:text-white shadow-2xl"
    >
      <span className="grid place-items-center w-10 h-10 shrink-0 rounded-[0.75rem] bg-gradient-to-b from-[#ff9f0a] to-[#ff3b30] text-white">
        <Bell className="w-5 h-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
            Hatırlatıcı · {reminder.category || 'Genel'}
          </span>
          <span className="ml-auto text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {(reminder.reminder_time || '').slice(0, 5)}
          </span>
        </div>
        <p className="mt-0.5 text-sm font-bold truncate">{reminder.title}</p>
        {reminder.description && (
          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{reminder.description}</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          {reminder.location && (
            <span className="inline-flex items-center gap-0.5">
              <MapPin className="w-3 h-3" />
              {reminder.location}
            </span>
          )}
          {reminder.people && (
            <span className="inline-flex items-center gap-0.5">
              <Users className="w-3 h-3" />
              {reminder.people}
            </span>
          )}
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onComplete?.(reminder.id)
              toast.dismiss(t.id)
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
          >
            <Check className="w-3 h-3" />
            Tamamlandı
          </button>
          <button
            type="button"
            onClick={() => toast.dismiss(t.id)}
            className="px-2.5 py-1 rounded-full bg-ink/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-ink/20"
          >
            Kapat
          </button>
        </div>
      </div>
    </motion.div>
  )
}

/**
 * useReminderNotifications - Global scheduler that checks active reminders and
 * triggers in-app and browser notifications at the configured reminder time.
 */
export function useReminderNotifications() {
  const { reminders, toggleReminder } = useReminders()

  useEffect(() => {
    if (!reminders.length) return

    const checkReminders = () => {
      const prefs = getReminderNotificationPrefs()
      if (!prefs.inAppEnabled && !prefs.browserEnabled) return

      let firedMap = {}
      try {
        firedMap = JSON.parse(localStorage.getItem(FIRED_NOTIFS_KEY) || '{}')
      } catch {
        firedMap = {}
      }

      const now = new Date()
      const nowMs = now.getTime()

      reminders.forEach((r) => {
        if (r.status || !r.reminder_date) return
        const timePart = (r.reminder_time || '09:00').slice(0, 5)
        const eventDate = new Date(`${r.reminder_date}T${timePart}:00`)
        if (Number.isNaN(eventDate.getTime())) return

        const beforeMins = Number(r.remind_before_minutes ?? 15)
        const triggerMs = eventDate.getTime() - beforeMins * 60 * 1000
        const fireKey = `${r.id}:${r.reminder_date}:${timePart}:${beforeMins}`

        // Trigger if we are past triggerMs and within 30 minutes after the event time
        if (nowMs >= triggerMs && nowMs <= eventDate.getTime() + 30 * 60 * 1000 && !firedMap[fireKey]) {
          firedMap[fireKey] = nowMs
          try {
            localStorage.setItem(FIRED_NOTIFS_KEY, JSON.stringify(firedMap))
          } catch {
            /* ignore */
          }

          if (prefs.inAppEnabled) {
            toast.custom(
              (t) => (
                <ReminderBanner
                  t={t}
                  reminder={r}
                  onComplete={(id) => toggleReminder(id, true)}
                />
              ),
              { id: `reminder-${r.id}`, duration: 12000 }
            )
          }

          if (
            prefs.browserEnabled &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          ) {
            try {
              const details = [
                `${r.reminder_date} ${timePart}`,
                r.location && `Lokasyon: ${r.location}`,
                r.people && `Kişiler: ${r.people}`,
                r.description,
              ]
                .filter(Boolean)
                .join(' · ')
              new Notification(`🔔 ${r.title}`, {
                body: details,
                icon: '/favicon.svg',
              })
            } catch {
              /* ignore browser notification error */
            }
          }
        }
      })
    }

    checkReminders()
    const timer = setInterval(checkReminders, 20000)
    return () => clearInterval(timer)
  }, [reminders, toggleReminder])
}

export default useReminders
