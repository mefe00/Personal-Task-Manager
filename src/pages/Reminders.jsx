import { useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Bell,
  BellRing,
  Plus,
  Calendar,
  Clock,
  MapPin,
  Users,
  Tag,
  Check,
  Pencil,
  Trash2,
  Sparkles,
  Loader2,
  AlertCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../components/ui/Modal'
import ActivePill from '../components/ui/ActivePill'
import {
  useReminders,
  REMINDER_CATEGORIES,
  REMIND_BEFORE_OPTIONS,
  getReminderNotificationPrefs,
  saveReminderNotificationPrefs,
} from '../hooks/useReminders'
import { usePreferences } from '../contexts/PreferencesContext'
import { geminiFetch, geminiModels, modelFor, localDate, describeError } from '../lib/assistant'
import { cn } from '../lib/utils'

const FIELD =
  'w-full px-4 py-3 rounded-xl bg-field border border-line text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all'
const LABEL = 'block mb-1 text-sm font-medium text-slate-700 dark:text-slate-300'

const AI_REMINDER_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    description: { type: 'STRING', nullable: true },
    reminder_date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD' },
    reminder_time: { type: 'STRING', nullable: true, description: 'HH:MM (24h)' },
    location: { type: 'STRING', nullable: true },
    people: { type: 'STRING', nullable: true },
    category: { type: 'STRING', nullable: true },
    remind_before_minutes: { type: 'INTEGER', nullable: true },
    needs_clarification: { type: 'BOOLEAN' },
    clarification_question: { type: 'STRING', nullable: true },
    confirmation_message: { type: 'STRING' },
  },
  required: ['title', 'needs_clarification', 'confirmation_message'],
}

const emptyForm = () => ({
  title: '',
  description: '',
  reminder_date: localDate(new Date()),
  reminder_time: '10:00',
  location: '',
  people: '',
  category: 'Toplantı',
  remind_before_minutes: 15,
})

/**
 * Reminders - Manual and AI-extracted reminder management & notification center.
 * Route: /reminders
 */
export default function Reminders() {
  const {
    reminders,
    loading,
    error,
    createReminder,
    updateReminder,
    toggleReminder,
    deleteReminder,
  } = useReminders()
  const { preferences } = usePreferences()

  const [filter, setFilter] = useState('upcoming') // upcoming | today | completed | all
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingReminder, setEditingReminder] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  // AI Natural Language Reminder Extraction + Mandatory Approval state
  const [aiInput, setAiInput] = useState('')
  const [aiParsing, setAiParsing] = useState(false)
  const [aiProposal, setAiProposal] = useState(null)

  // Notification permission & preference controls (6.3)
  const [notifPrefs, setNotifPrefs] = useState(getReminderNotificationPrefs)
  const [browserPerm, setBrowserPerm] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  )

  const todayStr = localDate(new Date())

  const filteredReminders = useMemo(() => {
    return reminders.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false
      if (filter === 'upcoming') return !r.status
      if (filter === 'today') return r.reminder_date === todayStr
      if (filter === 'completed') return Boolean(r.status)
      return true
    })
  }, [reminders, filter, categoryFilter, todayStr])

  const openCreateModal = (prefill = null) => {
    setEditingReminder(null)
    setForm({ ...emptyForm(), ...(prefill || {}) })
    setModalOpen(true)
  }

  const openEditModal = (reminder) => {
    setEditingReminder(reminder)
    setForm({
      title: reminder.title || '',
      description: reminder.description || '',
      reminder_date: reminder.reminder_date || todayStr,
      reminder_time: (reminder.reminder_time || '09:00').slice(0, 5),
      location: reminder.location || '',
      people: reminder.people || '',
      category: reminder.category || 'Genel',
      remind_before_minutes: Number(reminder.remind_before_minutes ?? 15),
    })
    setModalOpen(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.title.trim()) {
      toast.error('Hatırlatıcı başlığı gerekli')
      return
    }
    if (!form.reminder_date) {
      toast.error('Tarih seçimi gerekli')
      return
    }

    setSaving(true)
    const res = editingReminder
      ? await updateReminder(editingReminder.id, form)
      : await createReminder(form)
    setSaving(false)

    if (res.error) {
      toast.error(res.error.message || res.error)
      return
    }
    toast.success(editingReminder ? 'Hatırlatıcı güncellendi' : 'Hatırlatıcı oluşturuldu')
    setModalOpen(false)
    setAiProposal(null)
  }

  // 6.2 AI Natural Language Reminder Parser with Clarification & Mandatory Approval
  const handleAiParse = async (e) => {
    e.preventDefault()
    if (!aiInput.trim()) return
    const apiKey = preferences?.ai_api_key
    if (!apiKey) {
      toast.error('AI hatırlatıcı ayrıştırma için Settings -> AI Assistant bölümünden API anahtarınızı ekleyin')
      return
    }

    setAiParsing(true)
    setAiProposal(null)
    try {
      const now = new Date()
      const upcomingDays = []
      for (let d = 0; d <= 7; d++) {
        const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d)
        upcomingDays.push(
          `${localDate(dt)} = ${dt.toLocaleDateString('tr-TR', { weekday: 'long' })}${d === 0 ? ' (Bugün)' : d === 1 ? ' (Yarın)' : ''}`
        )
      }

      const prompt = [
        'Kullanıcının yazdığı ifadeden hatırlatıcı (reminder) bilgilerini ayrıştır.',
        `Şu anki tarih: ${localDate(now)} (${now.toLocaleDateString('tr-TR', { weekday: 'long' })}).`,
        'Yakın günlerin tarih tablosu:',
        ...upcomingDays.map((l) => `- ${l}`),
        `Kategoriler: ${REMINDER_CATEGORIES.join(', ')}.`,
        'Kurallar:',
        '- Tarih ve saati doğru ayrıştır ("saat 2 gibi" -> "14:00", "yarın saat 10\'da" -> yarının tarihi ve "10:00").',
        '- Eğer tarih veya saat belirsizse (ör. "Yarın çok önemli bir toplantım var" ama saat belirtilmemişse) TAHMİNDE BULUNMA: reminder_time=null, needs_clarification=true yap ve clarification_question içinde kullanıcıdan saati/detayı açıkça iste.',
        '- confirmation_message içinde kullanıcıya oluşturmak istediğin hatırlatıcı için onay sor.',
      ].join('\n')

      const res = await geminiFetch({
        apiKey,
        models: geminiModels(modelFor(preferences)),
        action: 'generateContent',
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: prompt }] },
          contents: [{ role: 'user', parts: [{ text: aiInput.trim() }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: AI_REMINDER_SCHEMA,
          },
        }),
      })
      const data = await res.json()
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('')
      if (!text) throw new Error('Hatırlatıcı ayrıştırılamadı')
      const parsed = JSON.parse(text)
      setAiProposal({
        ...parsed,
        reminder_date: parsed.reminder_date || todayStr,
        reminder_time: parsed.reminder_time || '',
        category: REMINDER_CATEGORIES.includes(parsed.category) ? parsed.category : 'Toplantı',
        remind_before_minutes: parsed.remind_before_minutes ?? 15,
      })
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setAiParsing(false)
    }
  }

  const handleApproveAiProposal = async () => {
    if (!aiProposal) return
    if (!aiProposal.reminder_date || !aiProposal.reminder_time) {
      toast.error('Lütfen onaylamadan önce tarih ve saat bilgisini tamamlayın')
      return
    }
    setSaving(true)
    const { error } = await createReminder(aiProposal)
    setSaving(false)
    if (error) {
      toast.error(error.message || error)
      return
    }
    toast.success('Hatırlatıcı onayınızla sisteme eklendi')
    setAiProposal(null)
    setAiInput('')
  }

  const handleRequestBrowserPermission = async () => {
    if (typeof Notification === 'undefined') {
      toast.error('Bu tarayıcı bildirimleri desteklemiyor')
      return
    }
    const perm = await Notification.requestPermission()
    setBrowserPerm(perm)
    if (perm === 'granted') {
      const updated = saveReminderNotificationPrefs({ browserEnabled: true })
      setNotifPrefs(updated)
      toast.success('Tarayıcı bildirim izni verildi')
    } else {
      const updated = saveReminderNotificationPrefs({ browserEnabled: false })
      setNotifPrefs(updated)
      toast.error('Tarayıcı bildirim izni reddedildi')
    }
  }

  const sendTestReminderNotification = () => {
    toast.success('Örnek hatırlatıcı bildirimi: Saat 14:00 - Toplantı (15 dk önce)')
    if (notifPrefs.browserEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('🔔 Hatırlatıcı Testi', {
        body: 'Hatırlatıcılarınız ilgili tarih ve saatte bu şekilde bildirilir.',
        icon: '/favicon.svg',
      })
    }
  }

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl sm:text-[2.5rem] leading-tight text-slate-900 dark:text-white mb-2">
            Reminders
          </h1>
          <p className="text-slate-600 dark:text-slate-400">
            Manuel veya AI destekli hatırlatıcılarınız, toplantılarınız, lokasyon ve zaman bildirimleriniz.
          </p>
        </div>

        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={() => openCreateModal()}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-neon transition-all"
        >
          <Plus className="w-5 h-5" />
          Yeni Hatırlatıcı
        </motion.button>
      </div>

      {/* 6.2 AI Natural Language Reminder Extractor + Confirmation Card */}
      <section className="panel rounded-2xl p-5 mb-6">
        <form onSubmit={handleAiParse} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Sparkles className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#bf5af2]" />
            <input
              type="text"
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder="Doğal dilde yazın: Örn. “Salı günü saat 14:00'te kız arkadaşımla Kadıköy'de buluşacağım”"
              className={cn(FIELD, 'pl-10')}
            />
          </div>
          <button
            type="submit"
            disabled={aiParsing || !aiInput.trim()}
            className="flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-neon disabled:opacity-50 shrink-0"
          >
            {aiParsing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            AI ile Ayrıştır
          </button>
        </form>

        {/* AI Proposal Approval & Clarification Box */}
        <AnimatePresence>
          {aiProposal && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-4 p-4 rounded-2xl bg-well border border-line space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 dark:text-slate-200 space-y-1">
                  <p className="font-semibold">{aiProposal.confirmation_message}</p>
                  {aiProposal.needs_clarification && aiProposal.clarification_question && (
                    <p className="text-amber-600 dark:text-amber-400 font-medium">
                      Açıklama Gerekiyor: {aiProposal.clarification_question}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={aiProposal.title}
                  onChange={(e) => setAiProposal({ ...aiProposal, title: e.target.value })}
                  placeholder="Başlık"
                  className="px-3 py-2 rounded-xl bg-field border border-line text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="date"
                  value={aiProposal.reminder_date}
                  onChange={(e) => setAiProposal({ ...aiProposal, reminder_date: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-field border border-line text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="time"
                  value={aiProposal.reminder_time}
                  onChange={(e) => setAiProposal({ ...aiProposal, reminder_time: e.target.value })}
                  required
                  className={cn(
                    'px-3 py-2 rounded-xl bg-field border text-xs text-slate-900 dark:text-white',
                    !aiProposal.reminder_time ? 'border-amber-500 ring-2 ring-amber-500/30' : 'border-line'
                  )}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={aiProposal.location || ''}
                  onChange={(e) => setAiProposal({ ...aiProposal, location: e.target.value })}
                  placeholder="Lokasyon (opsiyonel)"
                  className="px-3 py-2 rounded-xl bg-field border border-line text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={aiProposal.people || ''}
                  onChange={(e) => setAiProposal({ ...aiProposal, people: e.target.value })}
                  placeholder="İlgili kişiler (opsiyonel)"
                  className="px-3 py-2 rounded-xl bg-field border border-line text-xs text-slate-900 dark:text-white"
                />
                <select
                  value={aiProposal.category || 'Toplantı'}
                  onChange={(e) => setAiProposal({ ...aiProposal, category: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-field border border-line text-xs text-slate-900 dark:text-white"
                >
                  {REMINDER_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAiProposal(null)}
                  className="h-9 px-4 rounded-full bg-ink/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
                >
                  İptal
                </button>
                <button
                  type="button"
                  onClick={handleApproveAiProposal}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                >
                  <Check className="w-3.5 h-3.5" />
                  Onayla ve Hatırlatıcıyı Ekle
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* 6.3 Notification Settings Strip */}
      <section className="panel rounded-2xl p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500">
            <BellRing className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Bildirim İzinleri</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hatırlatıcı zamanı geldiğinde uygulama içi ve tarayıcı bildirimleri gösterilir.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(notifPrefs.inAppEnabled)}
              onChange={(e) =>
                setNotifPrefs(saveReminderNotificationPrefs({ inAppEnabled: e.target.checked }))
              }
              className="w-4 h-4 rounded border-line text-blue-600"
            />
            Uygulama İçi Bildirim
          </label>

          {browserPerm === 'granted' ? (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(notifPrefs.browserEnabled)}
                onChange={(e) =>
                  setNotifPrefs(saveReminderNotificationPrefs({ browserEnabled: e.target.checked }))
                }
                className="w-4 h-4 rounded border-line text-blue-600"
              />
              Tarayıcı Bildirimi (İzin Verildi)
            </label>
          ) : (
            <button
              type="button"
              onClick={handleRequestBrowserPermission}
              className="h-8 px-3 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-semibold hover:bg-blue-500/20"
            >
              Tarayıcı Bildirim İzni Ver
            </button>
          )}

          <button
            type="button"
            onClick={sendTestReminderNotification}
            className="h-8 px-3 rounded-full bg-ink/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
          >
            Test Bildirimi
          </button>
        </div>
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-well border border-line">
          {[
            { id: 'upcoming', label: 'Yaklaşan' },
            { id: 'today', label: 'Bugün' },
            { id: 'completed', label: 'Tamamlanan' },
            { id: 'all', label: 'Tümü' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                'relative isolate px-4 py-1.5 rounded-lg text-sm font-medium transition-colors',
                filter === tab.id
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              {filter === tab.id && <ActivePill layoutId="reminder-filter" />}
              {tab.label}
            </button>
          ))}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Kategori filtresi"
          className="h-10 px-3.5 rounded-xl bg-field border border-line text-sm text-slate-800 dark:text-slate-100"
        >
          <option value="all">Tüm Kategoriler</option>
          {REMINDER_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Loading / Error / Empty / List */}
      {loading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-sm mb-6">
          {error}
        </div>
      )}

      {!loading && filteredReminders.length === 0 && (
        <div className="text-center py-16 panel rounded-3xl">
          <Bell className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">
            Hatırlatıcı bulunmuyor
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
            Yeni bir hatırlatıcı ekleyebilir veya sesli asistana toplantı ve buluşmalarınızı söyleyebilirsiniz.
          </p>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold shadow-neon"
          >
            <Plus className="w-4 h-4" />
            Hatırlatıcı Oluştur
          </button>
        </div>
      )}

      {!loading && filteredReminders.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredReminders.map((rem) => {
            const beforeLabel =
              REMIND_BEFORE_OPTIONS.find((o) => o.value === Number(rem.remind_before_minutes))?.label ||
              `${rem.remind_before_minutes} dk önce`
            return (
              <motion.article
                key={rem.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn(
                  'panel rounded-2xl p-5 flex flex-col justify-between gap-3',
                  rem.status && 'opacity-65'
                )}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggleReminder(rem.id, !rem.status)}
                    className={cn(
                      'mt-0.5 flex items-center justify-center w-6 h-6 rounded-lg border-2 transition-all shrink-0',
                      rem.status
                        ? 'bg-neon-green border-transparent text-white'
                        : 'border-slate-400 dark:border-slate-500 hover:border-blue-500'
                    )}
                    aria-label={rem.status ? 'Tamamlanmadı işaretle' : 'Tamamlandı işaretle'}
                  >
                    {rem.status && <Check className="w-4 h-4" />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-semibold">
                        <Tag className="w-3 h-3" />
                        {rem.category || 'Genel'}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-medium">
                        <Bell className="w-3 h-3" />
                        {beforeLabel}
                      </span>
                    </div>

                    <h3
                      className={cn(
                        'text-base font-bold text-slate-900 dark:text-white break-words',
                        rem.status && 'line-through text-slate-400'
                      )}
                    >
                      {rem.title}
                    </h3>

                    {rem.description && (
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">
                        {rem.description}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200">
                        <Calendar className="w-3.5 h-3.5 text-blue-500" />
                        {rem.reminder_date}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200">
                        <Clock className="w-3.5 h-3.5 text-blue-500" />
                        {(rem.reminder_time || '').slice(0, 5)}
                      </span>
                      {rem.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                          {rem.location}
                        </span>
                      )}
                      {rem.people && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-purple-500" />
                          {rem.people}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(rem)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-ink/5"
                      title="Düzenle"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteReminder(rem.id)
                        toast.success('Hatırlatıcı silindi')
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10"
                      title="Sil"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </motion.article>
            )
          })}
        </div>
      )}

      {/* 6.1 Manual Reminder Create/Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingReminder ? 'Hatırlatıcıyı Düzenle' : 'Yeni Hatırlatıcı Oluştur'}
        wide
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className={LABEL}>Hatırlatıcı Başlığı *</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Örn: Kız arkadaşımla buluşma / Proje toplantısı"
              className={FIELD}
            />
          </div>

          <div>
            <label className={LABEL}>Açıklama</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Detaylar, konuşulacak konular veya notlar…"
              className={cn(FIELD, 'resize-none')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LABEL}>Tarih *</label>
              <input
                type="date"
                required
                value={form.reminder_date}
                onChange={(e) => setForm({ ...form, reminder_date: e.target.value })}
                className={FIELD}
              />
            </div>
            <div>
              <label className={LABEL}>Saat *</label>
              <input
                type="time"
                required
                value={form.reminder_time}
                onChange={(e) => setForm({ ...form, reminder_time: e.target.value })}
                className={FIELD}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LABEL}>Lokasyon</label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Örn: Kadıköy, Ofis, Zoom"
                className={FIELD}
              />
            </div>
            <div>
              <label className={LABEL}>İlgili Kişiler</label>
              <input
                type="text"
                value={form.people}
                onChange={(e) => setForm({ ...form, people: e.target.value })}
                placeholder="Örn: Kız arkadaşım, Ahmet, Ekip"
                className={FIELD}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LABEL}>Kategori</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={FIELD}
              >
                {REMINDER_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL}>Hatırlatma Zamanı</label>
              <select
                value={form.remind_before_minutes}
                onChange={(e) =>
                  setForm({ ...form, remind_before_minutes: Number(e.target.value) })
                }
                className={FIELD}
              >
                {REMIND_BEFORE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-11 px-5 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 h-11 px-6 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-neon disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingReminder ? 'Değişiklikleri Kaydet' : 'Hatırlatıcı Ekle'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
