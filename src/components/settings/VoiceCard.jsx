import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Mic, Volume2, BookOpen, FileDown, Trash2, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../ui/Modal'
import { usePreferences } from '../../contexts/PreferencesContext'
import { providerFor } from '../../lib/assistant'
import {
  TTS_VOICES,
  voiceSettings,
  saveVoiceSettings,
  VOICE_SETTINGS_CHANGED,
  DIARY_CHANGED_EVENT,
  speak,
  getDiaryEntries,
  deleteDiaryEntry,
  exportDiaryAsPdf,
} from '../../lib/voice'

/**
 * VoiceCard - Settings for the AI Voice Assistant:
 *  - Custom Assistant Name (e.g. "Muzaffer" -> Wake word becomes "Hey Muzaffer")
 *  - Natural TTS Voice & Speech Rhythm + Voice Preview
 *  - Conversation Mode & Wake Word toggle
 *  - Digital Diary toggle (5.1) + Saved Digital Diary viewer & PDF export
 */
export default function VoiceCard() {
  const { preferences, updatePreferences } = usePreferences()
  const [settings, setSettings] = useState(voiceSettings)
  const [nameDraft, setNameDraft] = useState(() => voiceSettings().assistantName || 'Planning')
  const [testingVoice, setTestingVoice] = useState(false)
  const [diaries, setDiaries] = useState(getDiaryEntries)
  const [readingDiary, setReadingDiary] = useState(null)
  const audioCtxRef = useRef(null)

  const hasGeminiKey = Boolean(preferences?.ai_api_key) && providerFor(preferences.ai_api_key) === 'gemini'

  useEffect(() => {
    const sync = () => {
      const next = voiceSettings()
      setSettings(next)
      setNameDraft(next.assistantName || 'Planning')
    }
    const syncDiaries = () => setDiaries(getDiaryEntries())
    window.addEventListener(VOICE_SETTINGS_CHANGED, sync)
    window.addEventListener(DIARY_CHANGED_EVENT, syncDiaries)
    return () => {
      window.removeEventListener(VOICE_SETTINGS_CHANGED, sync)
      window.removeEventListener(DIARY_CHANGED_EVENT, syncDiaries)
    }
  }, [])

  // Sync assistantName from user_preferences if stored there
  useEffect(() => {
    const savedRemoteName = preferences?.theme_config?.assistantName
    if (savedRemoteName && savedRemoteName !== voiceSettings().assistantName) {
      saveVoiceSettings({ assistantName: savedRemoteName })
    }
  }, [preferences?.theme_config?.assistantName])

  const handleSaveName = async (e) => {
    e.preventDefault()
    const clean = nameDraft.trim() || 'Planning'
    const updated = saveVoiceSettings({ assistantName: clean })
    setSettings(updated)
    if (preferences) {
      await updatePreferences({
        theme_config: { ...(preferences.theme_config || {}), assistantName: clean },
      })
    }
    toast.success(`Asistan ismi "${clean}" olarak güncellendi ("Hey ${clean}")`)
  }

  const handleTestVoice = async () => {
    setTestingVoice(true)
    try {
      audioCtxRef.current ??= new AudioContext()
      await audioCtxRef.current.resume()
      const name = settings.assistantName || 'Planning'
      await speak({
        ctx: audioCtxRef.current,
        apiKey: preferences?.ai_api_key,
        text: `Merhaba! Ben ${name}. Bana "Hey ${name}" diyerek seslenebilir, gününü anlatabilir veya görevlerini planlayabilirsin.`,
        lang: 'tr-TR',
      })
    } catch (err) {
      toast.error(err.message || 'Ses testi yapılamadı')
    } finally {
      setTestingVoice(false)
    }
  }

  const activeName = settings.assistantName || 'Planning'

  return (
    <motion.section
      id="voice"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.25 }}
      className="panel rounded-2xl p-6 scroll-mt-28"
    >
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-[#5e5ce6] to-[#ff375f] text-white">
          <Mic className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            AI Voice Assistant & Dijital Günlük
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Asistanınıza özel isim verin (&ldquo;Hey {activeName}&rdquo;), ses kalitesini ve Dijital Günlük tercihini yönetin.
          </p>
        </div>
      </div>

      {/* 4.2 Custom Assistant Name */}
      <form onSubmit={handleSaveName} className="mb-5 p-4 rounded-xl bg-well border border-line space-y-2.5">
        <label htmlFor="assistant-name-input" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
          AI Asistan İsmi (Wake Word)
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            id="assistant-name-input"
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder="Örn: Muzaffer"
            maxLength={40}
            className="flex-1 px-4 py-2.5 rounded-xl bg-field border border-line text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
          />
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-neon transition-all"
          >
            İsmi Kaydet
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Aktif uyandırma ifadesi:{' '}
          <span className="font-semibold text-blue-600 dark:text-blue-400">
            &ldquo;Hey {nameDraft.trim() || 'Planning'}&rdquo;
          </span>
        </p>
      </form>

      {/* 4.1 Natural TTS Voice & Speed */}
      <div className="mb-5 p-4 rounded-xl bg-well border border-line space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
            Ses Tonu ve Konuşma Ritmi (Doğal Türkçe TTS)
          </span>
          <button
            type="button"
            onClick={handleTestVoice}
            disabled={testingVoice}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50"
          >
            {testingVoice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
            Sesi Test Et
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Ses Karakteri
            </label>
            <select
              value={settings.ttsVoice || 'Aoede'}
              onChange={(e) => setSettings(saveVoiceSettings({ ttsVoice: e.target.value }))}
              className="w-full px-3 py-2.5 rounded-xl bg-field border border-line text-sm text-slate-900 dark:text-white focus:outline-none"
            >
              {TTS_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Konuşma Hızı ({Number(settings.speechRate || 1).toFixed(2)}x)
            </label>
            <input
              type="range"
              min="0.85"
              max="1.15"
              step="0.05"
              value={settings.speechRate || 1.0}
              onChange={(e) => setSettings(saveVoiceSettings({ speechRate: Number(e.target.value) }))}
              className="w-full mt-2 accent-blue-600"
            />
          </div>
        </div>
      </div>

      {/* Options Toggles: Wake Word, Conversation Mode, Digital Diary */}
      <div className="space-y-3">
        <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-well border border-line cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              &ldquo;Hey {activeName}&rdquo; Uyandırma Kelimesini Dinle (Wake Word)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Uygulama açıkken eller serbest şekilde &ldquo;Hey {activeName}&rdquo; dediğinizde sesli asistan sizi dinlemeye başlar.
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(settings.wakeWord)}
            onChange={(e) => setSettings(saveVoiceSettings({ wakeWord: e.target.checked }))}
            className="w-5 h-5 shrink-0 rounded border-line text-blue-500 focus:ring-blue-500/50"
          />
        </label>

        <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-well border border-line cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Sürekli Sohbet Modu (Conversation mode)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Her yanıttan sonra tekrar dokunmanıza gerek kalmadan sizi dinlemeye devam eder.
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(settings.conversation)}
            onChange={(e) => setSettings(saveVoiceSettings({ conversation: e.target.checked }))}
            className="w-5 h-5 shrink-0 rounded border-line text-blue-500 focus:ring-blue-500/50"
          />
        </label>

        <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-well border border-line cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Dijital Günlük Özelliği (Digital Diary)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aktif olduğunda, yalnızca konuşmanızın başında &ldquo;Bugün günümü anlatıyorum&rdquo; gibi bir ifade kullandığınızda konuşmanızı okunabilir bir günlüğe dönüştürür.
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(settings.digitalDiaryEnabled)}
            onChange={(e) => setSettings(saveVoiceSettings({ digitalDiaryEnabled: e.target.checked }))}
            className="w-5 h-5 shrink-0 rounded border-line text-blue-500 focus:ring-blue-500/50"
          />
        </label>
      </div>

      {/* Saved Digital Diary Entries */}
      {diaries.length > 0 && (
        <div className="mt-5 pt-5 border-t border-line">
          <div className="flex items-center gap-2 mb-3">
            <BookOpen className="w-4 h-4 text-blue-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Dijital Günlük Kayıtlarım ({diaries.length})
            </h3>
          </div>
          <ul className="space-y-2 max-h-60 overflow-y-auto">
            {diaries.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-well border border-line"
              >
                <button
                  type="button"
                  onClick={() => setReadingDiary(entry)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate hover:text-blue-600">
                    {entry.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {entry.content}
                  </p>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => exportDiaryAsPdf(entry)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-ink/5"
                    title="PDF Olarak İndir"
                  >
                    <FileDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      deleteDiaryEntry(entry.id)
                      toast.success('Günlük kaydı silindi')
                    }}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-500/10"
                    title="Sil"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!hasGeminiKey && (
        <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
          Sesli komutlar için yukarıdaki AI Assistant bölümüne ücretsiz Google AI Studio (Gemini) anahtarınızı ekleyin.
        </p>
      )}

      <Modal
        isOpen={Boolean(readingDiary)}
        onClose={() => setReadingDiary(null)}
        title={readingDiary?.title || 'Dijital Günlük'}
        size="xl"
      >
        {readingDiary && (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-well border border-line max-h-[58dvh] overflow-y-auto text-[15px] leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
              {readingDiary.content}
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => exportDiaryAsPdf(readingDiary)}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
              >
                <FileDown className="w-4 h-4" />
                PDF Olarak İndir
              </button>
              <button
                type="button"
                onClick={() => setReadingDiary(null)}
                className="h-10 px-5 rounded-full bg-ink/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
              >
                Kapat
              </button>
            </div>
          </div>
        )}
      </Modal>
    </motion.section>
  )
}
