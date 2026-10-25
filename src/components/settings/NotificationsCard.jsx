import { useState } from 'react'
import { motion } from 'framer-motion'
import { BellRing, Copy, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../contexts/AuthContext'

/**
 * NotificationsCard - Explains the email-webhook notifications and sends a
 * test one. A row inserted into `email_notifications` reaches every open
 * window of the user through Supabase Realtime and shows up as a banner.
 */
export default function NotificationsCard() {
  const { user } = useAuth()
  const [sending, setSending] = useState(false)
  const endpoint = `${import.meta.env.VITE_SUPABASE_URL || 'https://YOUR_PROJECT_REF.supabase.co'}/rest/v1/email_notifications`

  const sendTest = async () => {
    setSending(true)
    const { error } = await supabase.from('email_notifications').insert({
      user_id: user.id,
      sender: 'Planning',
      subject: 'Test notification',
      preview: 'Incoming email webhooks appear like this, here and in Mini mode.',
    })
    setSending(false)
    if (error) toast.error(`Could not send: ${error.message}`)
  }

  const copyUserId = async () => {
    try {
      await navigator.clipboard.writeText(user.id)
      toast.success('User ID copied')
    } catch {
      toast.error('Could not copy the user ID')
    }
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3 }}
      className="panel rounded-2xl p-6"
    >
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-[#ff3b30]/15 text-[#ff3b30]">
          <BellRing className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Email notifications</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Banners for incoming emails, in the app and in Mini mode.
          </p>
        </div>
      </div>

      <p className="text-sm text-slate-600 dark:text-slate-300">
        Point a mail automation (Zapier, Make, n8n or a forwarding rule) at your Supabase project. Each POST with a{' '}
        <code className="px-1 rounded bg-well text-[13px]">sender</code>,{' '}
        <code className="px-1 rounded bg-well text-[13px]">subject</code> and{' '}
        <code className="px-1 rounded bg-well text-[13px]">preview</code> for your user ID appears as a notification.
      </p>

      <dl className="mt-4 space-y-2 text-xs">
        <div className="p-3 rounded-xl bg-well border border-line">
          <dt className="text-slate-500 dark:text-slate-400">Endpoint</dt>
          <dd className="mt-0.5 font-mono text-slate-800 dark:text-slate-100 break-all">POST {endpoint}</dd>
        </div>
        <div className="flex items-center gap-2 p-3 rounded-xl bg-well border border-line">
          <div className="min-w-0 flex-1">
            <dt className="text-slate-500 dark:text-slate-400">Your user ID</dt>
            <dd className="mt-0.5 font-mono text-slate-800 dark:text-slate-100 truncate">{user?.id}</dd>
          </div>
          <button
            type="button"
            onClick={copyUserId}
            aria-label="Copy user ID"
            className="grid place-items-center w-8 h-8 shrink-0 rounded-lg text-slate-500 hover:bg-ink/5"
          >
            <Copy className="w-4 h-4" />
          </button>
        </div>
      </dl>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
        The automation authenticates with the service_role key, which must stay on the server side.
      </p>

      <button
        type="button"
        onClick={sendTest}
        disabled={sending}
        className="mt-5 w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-line bg-field text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-ink/5 transition-colors disabled:opacity-50"
      >
        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" />}
        Send a test notification
      </button>
    </motion.section>
  )
}
