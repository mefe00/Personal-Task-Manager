import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Mail,
  RefreshCw,
  Sparkles,
  Loader2,
  CalendarClock,
  Info,
  Settings as SettingsIcon,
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
  getMailSession,
  fetchRecentEmails,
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
 * MailCard - Dashboard widget showing the user's connected inbox (last 5 days),
 * centered full-email reader modal, and one-tap AI email summary & task analysis.
 */
export default function MailCard() {
  const { preferences } = usePreferences()
  const [config, setConfig] = useState(getMailConfig)
  const [session, setSession] = useState(getMailSession)
  const [emails, setEmails] = useState([])
  const [loading, setLoading] = useState(false)
  const [selectedMail, setSelectedMail] = useState(null)
  const [aiResult, setAiResult] = useState(null)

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

  const analyzeWithAi = async (targetEmails, title) => {
    const apiKey = preferences?.ai_api_key
    if (!apiKey) {
      toast.error('AI analizi için Settings -> AI Assistant bölümünden API anahtarınızı ekleyin')
      return
    }
    if (!config.aiAccessEnabled) {
      toast.error('Settings -> Mail bölümünden "AI Ajanının Maillere Erişmesine İzin Ver" seçeneğini aktif edin')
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

  return (
    <section className="panel rounded-3xl p-5 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="grid place-items-center w-10 h-10 shrink-0 rounded-2xl bg-gradient-to-b from-[#1e9bff] to-[#0062e0] text-white">
            <Mail className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Gelen Kutusu (Son {MAIL_RETENTION_DAYS} Gün)
              </h2>
              {session && (
                <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[11px] font-semibold">
                  {MAIL_PROVIDERS[session.provider]?.name || 'Mail'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {session
                ? session.email || 'Bağlı e-posta hesabınız'
                : 'Mail hesabınızı Settings üzerinden bağlayarak maillerinizi burada görüntüleyin'}
            </p>
          </div>
        </div>

        {session ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadEmails(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-well border border-line text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/5 disabled:opacity-50"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
              Yenile
            </button>
            <button
              type="button"
              onClick={() => analyzeWithAi(emails, 'Son 5 Günlük Mail Özeti ve Görev Analizi')}
              disabled={!emails.length || loading}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-40 shadow-neon"
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI ile Özetle
            </button>
          </div>
        ) : (
          <Link
            to="/settings#mail"
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 shadow-neon"
          >
            <SettingsIcon className="w-3.5 h-3.5" />
            Mail Hesabı Bağla
          </Link>
        )}
      </div>

      {/* 5-day retention notice */}
      <div className="mb-4 p-3 rounded-2xl bg-blue-500/[0.07] border border-blue-500/15 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Uygulama üzerinden yalnızca son 5 gün içerisinde gelen maillerinizi görüntüleyebilirsiniz. Daha eski maillerinize erişmek için kendi e-posta sağlayıcınızın platformunu kullanabilirsiniz.
        </p>
      </div>

      {!session ? (
        <div className="py-8 text-center rounded-2xl bg-well/50 border border-line">
          <Mail className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Henüz bir e-posta hesabı bağlanmadı
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Settings bölümünden Gmail veya Outlook hesabınızla giriş yaptığınızda son 5 günlük mailleriniz burada listelenir.
          </p>
        </div>
      ) : loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
          Son 5 günün mailleri getiriliyor…
        </div>
      ) : emails.length === 0 ? (
        <div className="py-10 text-center rounded-2xl bg-well/50 border border-line text-sm text-slate-500 dark:text-slate-400">
          Son 5 gün içerisinde gelen mail bulunamadı.
        </div>
      ) : (
        <div className="rounded-2xl border border-line overflow-hidden bg-well/40">
          <div className="flex items-center justify-between px-4 py-2 border-b border-line bg-well text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span className="flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-blue-500" />
              {emails.length} e-posta listeleniyor
            </span>
            <Link
              to="/settings#mail"
              className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Mail Ayarları
            </Link>
          </div>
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
    </section>
  )
}
