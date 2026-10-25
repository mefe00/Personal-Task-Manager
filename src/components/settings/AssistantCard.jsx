import { useState } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { Sparkles, Eye, EyeOff, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { usePreferences } from '../../contexts/PreferencesContext'
import { PROVIDERS, providerFor } from '../../lib/assistant'

const INPUT =
  'w-full px-4 py-3 rounded-xl bg-field border border-line text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all disabled:opacity-50'

/**
 * AssistantCard - Settings for the BYOK AI assistant: the user's own
 * Anthropic or OpenAI API key (provider detected from the key) and the model.
 * Both live in the private `user_preferences` row.
 */
export default function AssistantCard() {
  const { preferences, updatePreferences } = usePreferences()
  const [apiKey, setApiKey] = useState(preferences?.ai_api_key || '')
  const [model, setModel] = useState(preferences?.ai_model || '')
  const [reveal, setReveal] = useState(false)
  const [saving, setSaving] = useState(false)

  // ai_model arrives with the Phase 9 Task 6-8 SQL update.
  const hasModelColumn = Boolean(preferences && 'ai_model' in preferences)
  // Unknown until a key is typed.
  const provider = apiKey.trim() ? PROVIDERS[providerFor(apiKey.trim())] : null
  const suggestions = provider ? provider.models : Object.values(PROVIDERS).flatMap((p) => p.models)
  const foreignModel = Boolean(provider && model.trim() && !provider.owns(model.trim()))

  const save = async (nextKey) => {
    setSaving(true)
    const patch = { ai_api_key: nextKey || null }
    if (hasModelColumn) patch.ai_model = model.trim() || null
    const { error } = await updatePreferences(patch)
    setSaving(false)
    if (error) {
      toast.error(`Could not save: ${error.message || error}`)
      return
    }
    toast.success(nextKey ? 'Assistant settings saved' : 'API key removed')
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    save(apiKey.trim())
  }

  const removeKey = () => {
    setApiKey('')
    save('')
  }

  return (
    <motion.section
      id="assistant"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2 }}
      className="panel rounded-2xl p-6 scroll-mt-28"
    >
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-[#0a84ff] to-[#bf5af2] text-white">
          <Sparkles className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">AI assistant</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bring your own Anthropic, OpenAI or Google Gemini key, then ask from the{' '}
            <Link to="/assistant" className="text-blue-600 dark:text-blue-400 font-medium hover:underline">
              Assistant
            </Link>
            .
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="ai-key" className="flex items-center justify-between mb-1 text-sm font-medium text-slate-700 dark:text-slate-300">
            API key
            {provider && (
              <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-xs font-semibold text-blue-600 dark:text-blue-400">
                {provider.label} key
              </span>
            )}
          </label>
          <div className="relative">
            <input
              id="ai-key"
              type={reveal ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Anthropic, OpenAI or Google AI Studio key"
              autoComplete="off"
              spellCheck="false"
              className={`${INPUT} pr-12 font-mono text-sm`}
            />
            <button
              type="button"
              onClick={() => setReveal((v) => !v)}
              aria-label={reveal ? 'Hide key' : 'Show key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 grid place-items-center w-9 h-9 rounded-lg text-slate-500 hover:bg-ink/5"
            >
              {reveal ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="ai-model" className="block mb-1 text-sm font-medium text-slate-700 dark:text-slate-300">
            Model
          </label>
          <input
            id="ai-model"
            list="ai-models"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={provider ? `${provider.models[0]} (default)` : 'Default model of your provider'}
            disabled={!hasModelColumn}
            spellCheck="false"
            className={`${INPUT} font-mono text-sm`}
          />
          <datalist id="ai-models">
            {suggestions.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          {foreignModel ? (
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
              {model.trim()} is not a {provider.label} model, so {provider.models[0]} is used. Pick one from the list
              or leave the field empty.
            </p>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {hasModelColumn
                ? 'Leave empty for the default model.'
                : 'Run phase9_task6_8_sql_updates.sql in Supabase to choose a model. The default is used until then.'}
            </p>
          )}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          The key is stored in your private preferences (only you can read it) and is sent from this browser
          straight to {provider ? provider.label : 'the provider'}, together with your tasks, projects and time logs when you ask a question.
        </p>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-neon transition-all disabled:opacity-50"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save
          </button>
          {preferences?.ai_api_key && (
            <button
              type="button"
              onClick={removeKey}
              disabled={saving}
              className="px-5 py-3 rounded-xl border border-line bg-field text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
            >
              Remove key
            </button>
          )}
        </div>
      </form>
    </motion.section>
  )
}
