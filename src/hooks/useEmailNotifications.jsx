/* eslint-disable react-refresh/only-export-components */
import { useEffect } from 'react'
import toast from 'react-hot-toast'
import { motion } from 'framer-motion'
import { Mail } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'

/** iOS-style notification banner for one incoming email. Tap to dismiss. */
function MailBanner({ t, mail }) {
  return (
    <motion.button
      type="button"
      onClick={() => toast.dismiss(t.id)}
      initial={{ opacity: 0, y: -24, scale: 0.92 }}
      animate={t.visible ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: -16, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
      aria-label={`New email from ${mail.sender}: ${mail.subject}. Dismiss`}
      className="glass w-[min(92vw,24rem)] flex items-start gap-3 p-3 rounded-[1.4rem] text-left text-slate-900 dark:text-white"
    >
      <span className="grid place-items-center w-10 h-10 shrink-0 rounded-[0.7rem] bg-gradient-to-b from-[#1e9bff] to-[#0062e0] text-white">
        <Mail className="w-5 h-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Mail</span>
          <span className="ml-auto text-[11px] text-slate-500 dark:text-slate-400">now</span>
        </span>
        <span className="block text-sm font-semibold truncate">{mail.sender}</span>
        <span className="block text-sm truncate">{mail.subject}</span>
        {mail.preview && (
          <span className="block text-[13px] leading-snug text-slate-600 dark:text-slate-300 line-clamp-2">{mail.preview}</span>
        )}
      </span>
    </motion.button>
  )
}

/**
 * useEmailNotifications - Shows incoming "email webhooks" as push-style
 * banners. Any service (Zapier, Make, n8n, a mail forwarder) can insert a row
 * into `email_notifications`; Supabase Realtime delivers the insert to every
 * open window of that user, so the main app and the Mini-Widget both show it.
 */
export function useEmailNotifications() {
  const { user } = useAuth()
  const userId = user?.id

  useEffect(() => {
    if (!userId) return
    // A fresh topic per subscription, so a quick re-subscribe (StrictMode,
    // sign-in switch) never reuses a channel that is still closing.
    const channel = supabase
      .channel(`email-notifications:${userId}:${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'email_notifications', filter: `user_id=eq.${userId}` },
        ({ new: mail }) => toast.custom((t) => <MailBanner t={t} mail={mail} />, { id: mail.id, duration: 7000 })
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [userId])
}

export default useEmailNotifications
