import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Mic } from 'lucide-react'
import { usePreferences } from '../../contexts/PreferencesContext'
import { providerFor } from '../../lib/assistant'
import { voiceSettings, saveVoiceSettings, VOICE_SETTINGS_CHANGED } from '../../lib/voice'

const OPTIONS = [
  {
    key: 'conversation',
    title: 'Conversation mode',
    text: 'Keeps listening after each answer, so you can ask a follow-up or add more without tapping. Stay quiet for a few seconds or say “that’s all” to finish.',
  },
  {
    key: 'wakeWord',
    title: 'Listen for “Hey Planning”',
    text: 'Starts a voice command hands-free while the app is open. Recognition runs offline in this browser and nothing is sent until you say the phrase. The first start downloads a 40 MB speech model; the dot on the microphone button turns green when it is listening.',
  },
]

/**
 * VoiceCard - Voice command options for this device (microphone access is
 * per device, so they live in this browser, not in the account).
 */
export default function VoiceCard() {
  const { preferences } = usePreferences()
  const [settings, setSettings] = useState(voiceSettings)
  const hasGeminiKey = Boolean(preferences?.ai_api_key) && providerFor(preferences.ai_api_key) === 'gemini'

  // The voice button turns the wake word off again when it cannot start.
  useEffect(() => {
    const sync = () => setSettings(voiceSettings())
    window.addEventListener(VOICE_SETTINGS_CHANGED, sync)
    return () => window.removeEventListener(VOICE_SETTINGS_CHANGED, sync)
  }, [])

  return (
    <motion.section
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.25 }}
      className="panel rounded-2xl p-6"
    >
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-[#5e5ce6] to-[#ff375f] text-white">
          <Mic className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Voice commands</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Options for the microphone button on this device.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {OPTIONS.map((option) => (
          <label
            key={option.key}
            className="flex items-center justify-between gap-4 p-4 rounded-xl bg-well border border-line cursor-pointer"
          >
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{option.title}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{option.text}</p>
            </div>
            <input
              type="checkbox"
              checked={settings[option.key]}
              onChange={(e) => saveVoiceSettings({ [option.key]: e.target.checked })}
              className="w-5 h-5 shrink-0 rounded border-line text-blue-500 focus:ring-blue-500/50"
            />
          </label>
        ))}
      </div>

      {!hasGeminiKey && (
        <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
          Voice commands need a Google AI Studio key in AI assistant above.
        </p>
      )}
    </motion.section>
  )
}
