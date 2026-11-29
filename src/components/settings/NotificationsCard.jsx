import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Mail,
  RefreshCw,
  LogOut,
  ShieldCheck,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  CalendarClock,
} from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../ui/Modal'
import { usePreferences } from '../../contexts/PreferencesContext'
import { modelFor, sendChat, describeError } from '../../lib/assistant'
import {
  MAIL_PROVIDERS,
  MAIL_RETENTION_DAYS,
  MAIL_CHANGED_EVENT,
  getMailConfig,
  saveMailConfig,
  getMailSession,
  saveMailSession,
  authenticateMailProvider,
  disconnectMailAccount,
  fetchRecentEmails,
  captureMailOAuthCallbackFromUrl,
} from '../../lib/mail'
import { cn } from '../../lib/utils'

const formatMailDate = (iso) => {
  if (!iso) return ''
  return new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * NotificationsCard (Mail System) - Direct OAuth 2.0 mail integration
 * for Google Gmail and Microsoft Outlook with a strict 5-day window,
 * zero database storage, in-app mail reader, and AI agent analysis.
 */
export default function NotificationsCard() {
  const { preferences } = usePreferences()
  const [config, setConfig] = useState(getMailConfig)
  const [session, setSession] = useState(() => {
    captureMailOAuthCallbackFromUrl()
    return getMailSession()
  })
  const [emails, setEmails] = useState([])
  const [loading, setLoading] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [selectedMail, setSelectedMail] = useState(null)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [manualToken, setManualToken] = useState('')
  const [aiResult, setAiResult] = useState(null) // { title, text, loading }

  useEffect(() => {
    const sync = () => {
      setConfig(getMailConfig())
      setSession(getMailSession())
    }
    window.addEventListener(MAIL_CHANGED_EVENT, sync)
    return () => window.removeEventListener(MAIL_CHANGED_EVENT, sync)
  }, [])

  const loadEmails = async (force = false) => {
    if (!getMailSession()?.accessToken) return
    setLoading(true)
    try {
      const res = await fetchRecentEmails({ force })
      setEmails(res.emails || [])
      setSession(getMailSession())
    } catch (err) {
      toast.error(err.message || 'Mailler alınamadı')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let mounted = true
    if (!session?.accessToken) {
      Promise.resolve().then(() => {
        if (mounted) setEmails([])
      })
      return () => {
        mounted = false
      }
    }
    Promise.resolve().then(() => {
      if (mounted) loadEmails(false)
    })
    return () => {
      mounted = false
    }
  }, [session?.accessToken, session?.provider])

  const handleProviderSelect = (providerId) => {
    const updated = saveMailConfig({ provider: providerId })
    setConfig(updated)
  }

  const handleConnect = async () => {
    setConnecting(true)
    try {
      const nextSession = await authenticateMailProvider(config.provider)
      if (nextSession) {
        setSession(nextSession)
        toast.success(`${MAIL_PROVIDERS[config.provider]?.name} bağlandı`)
      }
    } catch (err) {
      toast.error(err.message || 'Mail bağlantısı kurulamadı')
      setShowAdvanced(true)
    } finally {
      setConnecting(false)
    }
  }

  const handleManualTokenConnect = (e) => {
    e.preventDefault()
    if (!manualToken.trim()) {
      toast.error('Lütfen geçerli bir OAuth erişim tokenı girin')
      return
    }
    const next = saveMailSession({
      provider: config.provider,
      accessToken: manualToken.trim(),
      expiresIn: 3600,
    })
    setManualToken('')
    setSession(next)
    toast.success('Mail oturumu başlatıldı')
  }

  const handleDisconnect = async () => {
    await disconnectMailAccount()
    setSession(null)
    setEmails([])
    toast.success('Mail hesabı bağlantısı kesildi')
  }

  const analyzeWithAi = async (targetEmails, title) => {
    const apiKey = preferences?.ai_api_key
    if (!apiKey) {
      toast.error('AI analizi için Settings -> AI Assistant bölümünden API anahtarınızı ekleyin')
      return
    }
    if (!config.aiAccessEnabled) {
      toast.error('Önce "AI Ajanının Maillere Erişmesine İzin Ver" seçeneğini aktif edin')
      return
    }
    if (!targetEmails.length) {
      toast.error('Analiz edilecek mail bulunamadı')
      return
    }

    setAiResult({ title, text: '', loading: true })
    const mailDump = targetEmails
      .map(
        (m, i) =>
          `### Mail ${i + 1}\nGönderen: ${m.sender}\nKonu: ${m.subject}\nTarih: ${formatMailDate(m.date)}\nİçerik:\n${m.body || m.snippet}`
      )
      .join('\n\n---\n\n')

    try {
      const reply = await sendChat({
        apiKey,
        model: modelFor(preferences),
        system: [
          'Sen kullanıcının Planning uygulaması içindeki kişisel e-posta ve planlama AI asistanısın.',
          'Verilen e-postaları Türkçe olarak analiz et ve şu başlıklarla net, yapılandırılmış bir rapor sun:',
          '1. **Genel Özet**: Önemli maillerin kısa özeti.',
          '2. **Tespit Edilen Görevler ve Aksiyonlar**: Yapılması gereken işler.',
          '3. **Önemli Tarihler ve Toplantılar**: Varsa toplantı, teslim tarihi veya randevular.',
          '4. **Kritik Bilgiler**: Gözden kaçmaması gereken detaylar.',
          'Yalnızca maillerde gerçekten yer alan bilgileri kullan, tahmin yürütme.',
        ].join('\n'),
        messages: [{ role: 'user', text: mailDump }],
        onText: (snapshot) => setAiResult({ title, text: snapshot, loading: true }),
      })
      setAiResult({ title, text: reply.text, loading: false })
    } catch (err) {
      setAiResult({ title, text: describeError(err), loading: false })
    }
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
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Mail Entegrasyonu</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              E-posta hesabınızı bağlayın, son {MAIL_RETENTION_DAYS} günlük maillerinizi görüntüleyin ve AI ajanına analiz ettirin.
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

      {/* Mandatory 5-day retention information banner (2.2) */}
      <div className="mb-5 p-3.5 rounded-xl bg-blue-500/[0.08] border border-blue-500/20 flex items-start gap-3">
        <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
          Uygulama üzerinden yalnızca son 5 gün içerisinde gelen maillerinizi görüntüleyebilirsiniz. Daha eski maillerinize erişmek için kendi e-posta sağlayıcınızın platformunu kullanabilirsiniz.
        </p>
      </div>

      {/* Step 1: Select Mail Provider */}
      <div className="mb-4">
        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
          1. E-Posta Sağlayıcısı Seçin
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
                  {p.badge} · Salt Okunur OAuth 2.0
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* AI Agent Permission Toggle (2.3) */}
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

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full flex items-center justify-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 py-1"
          >
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            OAuth Client ID / Doğrudan Erişim Ayarları
          </button>

          {showAdvanced && (
            <div className="p-4 rounded-xl bg-well border border-line space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {config.provider === 'gmail' ? 'Google OAuth Client ID' : 'Microsoft Entra (Azure) Client ID'}
                </label>
                <input
                  type="text"
                  value={config.provider === 'gmail' ? config.googleClientId : config.microsoftClientId}
                  onChange={(e) =>
                    setConfig(
                      saveMailConfig(
                        config.provider === 'gmail'
                          ? { googleClientId: e.target.value }
                          : { microsoftClientId: e.target.value }
                      )
                    )
                  }
                  placeholder={
                    config.provider === 'gmail'
                      ? 'xxxx.apps.googleusercontent.com'
                      : '00000000-0000-0000-0000-000000000000'
                  }
                  className="w-full px-3 py-2 rounded-lg bg-field border border-line text-slate-900 dark:text-white font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Redirect URI: <code className="px-1 rounded bg-field">{window.location.origin}/settings</code>
                </p>
              </div>

              <form onSubmit={handleManualTokenConnect} className="pt-2 border-t border-line space-y-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  veya OAuth 2.0 Erişim Token&apos;ı ile Hızlı Bağlan
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value)}
                    placeholder="ya29.a0... / EwB4A8l6..."
                    className="flex-1 px-3 py-2 rounded-lg bg-field border border-line text-slate-900 dark:text-white font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700"
                  >
                    Bağla
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Connected Account Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-well border border-line">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {MAIL_PROVIDERS[session.provider]?.name || 'Bağlı Hesap'}
              </p>
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {session.email || 'OAuth 2.0 Oturumu Aktif'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadEmails(true)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-field border border-line text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/5 disabled:opacity-50"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
                Yenile
              </button>
              <button
                type="button"
                onClick={() => analyzeWithAi(emails, 'Son 5 Günlük Mail Özeti ve Görev Analizi')}
                disabled={!emails.length || loading}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                AI ile Özetle
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold hover:bg-red-500/20"
                title="Bağlantıyı Kes"
              >
                <LogOut className="w-3.5 h-3.5" />
                Çıkış
              </button>
            </div>
          </div>

          {/* Inbox List (Last 5 Days Only) */}
          <div className="rounded-2xl border border-line overflow-hidden bg-well/40">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-line bg-well text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-blue-500" />
                Son {MAIL_RETENTION_DAYS} Günün Mailleri ({emails.length})
              </span>
              <span className="text-[11px] font-normal text-slate-400">Veritabanında saklanmaz</span>
            </div>

            {loading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                Son 5 günün mailleri getiriliyor…
              </div>
            ) : emails.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Son 5 gün içerisinde gelen mail bulunamadı.
              </div>
            ) : (
              <ul className="divide-y divide-line max-h-96 overflow-y-auto">
                {emails.map((mail) => (
                  <li key={mail.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedMail(mail)}
                      className="w-full px-4 py-3 text-left hover:bg-ink/5 transition-colors flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {mail.unread && (
                            <span className="inline-block w-2 h-2 rounded-full bg-blue-500 mr-1.5" />
                          )}
                          {mail.sender}
                        </span>
                        <time className="text-[11px] text-slate-400 shrink-0">
                          {formatMailDate(mail.date)}
                        </time>
                      </div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {mail.subject}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                        {mail.snippet}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Single Mail Reader Modal */}
      <Modal
        isOpen={Boolean(selectedMail)}
        onClose={() => setSelectedMail(null)}
        title={selectedMail?.subject || 'E-Posta'}
        size="xl"
      >
        {selectedMail && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-well border border-line text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Gönderen: {selectedMail.sender}
                </span>
                <span className="text-slate-500">{formatMailDate(selectedMail.date)}</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-well/60 border border-line max-h-[50dvh] overflow-y-auto text-sm leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
              {selectedMail.body || selectedMail.snippet || '(İçerik boş)'}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = selectedMail
                  setSelectedMail(null)
                  analyzeWithAi([target], `Mail Analizi: ${target.subject}`)
                }}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Bu Maili AI Ajanına Analiz Ettir
              </button>
              <button
                type="button"
                onClick={() => setSelectedMail(null)}
                className="h-10 px-5 rounded-full bg-ink/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
              >
                Kapat
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* AI Mail Summary & Task Extraction Modal */}
      <Modal
        isOpen={Boolean(aiResult)}
        onClose={() => setAiResult(null)}
        title={aiResult?.title || 'AI Mail Analizi'}
        size="xl"
      >
        {aiResult && (
          <div className="space-y-4">
            <div className="min-h-40 max-h-[55dvh] overflow-y-auto p-4 rounded-2xl bg-well text-sm leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:text-slate-100">
              {aiResult.text || (
                <span className="inline-flex items-center gap-2 text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                  AI ajanı maillerinizi inceliyor…
                </span>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setAiResult(null)}
                className="h-10 px-5 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
              >
                Tamam
              </button>
            </div>
          </div>
        )}
      </Modal>
    </motion.section>
  )
}
