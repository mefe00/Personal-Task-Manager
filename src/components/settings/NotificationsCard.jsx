import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Mail,
  LogOut,
  ShieldCheck,
  Info,
  Loader2,
  AlertCircle,
  ArrowRight,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  MAIL_PROVIDERS,
  MAIL_RETENTION_DAYS,
  MAIL_CHANGED_EVENT,
  getMailConfig,
  saveMailConfig,
  getMailSession,
  authenticateMailProvider,
  disconnectMailAccount,
  fetchRecentEmails,
  captureMailOAuthCallbackFromUrl,
} from '../../lib/mail'
import { cn } from '../../lib/utils'

/**
 * NotificationsCard (Settings -> Mail Account Setup)
 *
 * Settings holds ONLY the account connection and permission setup:
 *  1. Select mail provider (Google Gmail or Microsoft Outlook)
 *  2. Sign in & approve OAuth permissions (or disconnect)
 *  3. Toggle AI Agent permission for mail access
 *
 * Actual emails are displayed on the main Dashboard page (MailCard).
 */
export default function NotificationsCard() {
  const [config, setConfig] = useState(getMailConfig)
  const [session, setSession] = useState(() => {
    captureMailOAuthCallbackFromUrl()
    return getMailSession()
  })
  const [connecting, setConnecting] = useState(false)
  const [setupNotice, setSetupNotice] = useState(null)

  useEffect(() => {
    const sync = () => {
      setConfig(getMailConfig())
      setSession(getMailSession())
    }
    window.addEventListener(MAIL_CHANGED_EVENT, sync)
    return () => window.removeEventListener(MAIL_CHANGED_EVENT, sync)
  }, [])

  // Prefetch account profile email in background once connected
  useEffect(() => {
    if (session?.accessToken && !session?.email) {
      fetchRecentEmails({ force: false })
        .then(() => setSession(getMailSession()))
        .catch(() => {})
    }
  }, [session?.accessToken, session?.email])

  const handleProviderSelect = (providerId) => {
    setSetupNotice(null)
    const updated = saveMailConfig({ provider: providerId })
    setConfig(updated)
  }

  const handleConnect = async () => {
    setConnecting(true)
    setSetupNotice(null)
    try {
      const nextSession = await authenticateMailProvider(config.provider)
      if (nextSession) {
        setSession(nextSession)
        toast.success(`${MAIL_PROVIDERS[config.provider]?.name} bağlandı! Maillerinizi Ana Sayfada görüntüleyebilirsiniz.`)
      }
    } catch (err) {
      if (err?.code === 'OAUTH_NOT_CONFIGURED') {
        setSetupNotice(err.message)
      } else {
        toast.error(err.message || 'Mail bağlantısı kurulamadı')
      }
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    await disconnectMailAccount()
    setSession(null)
    toast.success('Mail hesabı bağlantısı kesildi')
  }

  const activeProvider = MAIL_PROVIDERS[config.provider] || MAIL_PROVIDERS.gmail

  return (
    <motion.section
      id="mail"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3 }}
      className="panel rounded-2xl p-6 scroll-mt-28"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-b from-[#1e9bff] to-[#0062e0] text-white">
            <Mail className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Mail Hesabı Bağlantısı</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              E-posta hesabınızı buradan bağlayın; son {MAIL_RETENTION_DAYS} günlük mailleriniz Ana Sayfada (Dashboard) görüntülenir.
            </p>
          </div>
        </div>

        {session && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            Bağlı
          </span>
        )}
      </div>

      {/* Mandatory 5-day retention information banner */}
      <div className="mb-5 p-3.5 rounded-xl bg-blue-500/[0.08] border border-blue-500/20 flex items-start gap-3">
        <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
          Uygulama üzerinden yalnızca son 5 gün içerisinde gelen maillerinizi görüntüleyebilirsiniz. Daha eski maillerinize erişmek için kendi e-posta sağlayıcınızın platformunu kullanabilirsiniz.
        </p>
      </div>

      {/* Step 1: Select Mail Provider */}
      <div className="mb-4">
        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
          E-Posta Sağlayıcısı Seçin
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          {Object.values(MAIL_PROVIDERS).map((p) => {
            const selected = config.provider === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleProviderSelect(p.id)}
                className={cn(
                  'flex flex-col items-start p-3.5 rounded-xl border text-left transition-all',
                  selected
                    ? 'border-blue-500 bg-blue-500/10 text-slate-900 dark:text-white shadow-neon'
                    : 'border-line bg-well text-slate-700 dark:text-slate-300 hover:bg-ink/5'
                )}
              >
                <span className="text-sm font-semibold">{p.name}</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {p.badge}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* AI Agent Permission Toggle */}
      <label className="mb-5 flex items-center justify-between gap-4 p-3.5 rounded-xl bg-well border border-line cursor-pointer">
        <div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            AI Ajanının Maillere Erişmesine İzin Ver
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            AI asistanı günlük maillerinizi özetleyebilir, belirli bir maili okuyabilir ve içindeki görev/toplantı bilgilerini tespit edebilir.
          </p>
        </div>
        <input
          type="checkbox"
          checked={Boolean(config.aiAccessEnabled)}
          onChange={(e) => setConfig(saveMailConfig({ aiAccessEnabled: e.target.checked }))}
          className="w-5 h-5 shrink-0 rounded border-line text-blue-500 focus:ring-blue-500/50"
        />
      </label>

      {/* Step 2: Authenticate or Manage Connected Account */}
      {!session ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting}
            className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-neon transition-all disabled:opacity-50"
          >
            {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            {activeProvider.name} ile Giriş Yap ve İzinleri Onayla
          </button>

          {setupNotice && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{setupNotice}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-well border border-line">
          <div className="min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {MAIL_PROVIDERS[session.provider]?.name || 'Bağlı Hesap'}
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {session.email || 'E-posta hesabınız bağlı'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 shadow-neon"
            >
              Ana Sayfada Mailleri Gör
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold hover:bg-red-500/20"
              title="Bağlantıyı Kes"
            >
              <LogOut className="w-3.5 h-3.5" />
              Bağlantıyı Kes
            </button>
          </div>
        </div>
      )}
    </motion.section>
  )
}
