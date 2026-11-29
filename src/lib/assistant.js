import { formatDuration } from './utils'

/**
 * AI assistant plumbing (BYOK): picks the provider from the user's own API
 * key, turns their tasks, projects and time logs into a system prompt, and
 * sends the conversation straight from the browser to the provider.
 */

// `owns` tells whether a model name belongs to the provider. Gemini defaults to
// Google's "latest Flash-Lite" alias (fast, and it survives model renames);
// the other Gemini models double as fallbacks when one is overloaded.
export const PROVIDERS = {
  anthropic: {
    label: 'Anthropic',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    owns: (model) => model.startsWith('claude-'),
  },
  gemini: {
    label: 'Google Gemini',
    models: ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.5-flash'],
    owns: (model) => model.startsWith('gemini-'),
  },
  openai: {
    label: 'OpenAI',
    models: ['gpt-5-mini', 'gpt-5'],
    owns: (model) => !/^(claude|gemini)-/.test(model),
  },
}

/**
 * Provider from the key prefix: Anthropic `sk-ant-`, OpenAI `sk-`; anything
 * else is a Google AI Studio key (`AIza...`, `AQ....` and later formats).
 */
export function providerFor(apiKey) {
  if (apiKey?.startsWith('sk-ant-')) return 'anthropic'
  if (apiKey?.startsWith('sk-')) return 'openai'
  return 'gemini'
}

/**
 * The model saved in Settings, or the provider's default. A saved model of
 * another provider (left over after swapping keys) falls back to the default.
 */
export function modelFor(preferences) {
  const provider = PROVIDERS[providerFor(preferences?.ai_api_key)]
  const saved = preferences?.ai_model?.trim()
  return saved && provider.owns(saved) ? saved : provider.models[0]
}

// ponytail: every task rides along in the system prompt; past a few hundred
// tasks, switch to tool calls that query Supabase on demand.
const MAX_TASKS = 400

export const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// ponytail: the newest notes, shortened, ride along; search the notebook on
// demand (a tool call) if answers start to need older or longer ones.
const MAX_NOTES = 40
const NOTE_PREVIEW = 600
const MAX_EMAILS = 25
const EMAIL_PREVIEW = 900

/** System prompt with the user's live data, so the model can answer from it. */
export function buildSystemPrompt({ tasks, projects, logs, notes = [], emails = [], reminders = [], now = new Date() }) {
  const today = localDate(now)
  const projectName = new Map(projects.map((p) => [p.id, p.name]))
  const titleOf = new Map(tasks.map((t) => [t.id, t.title]))

  const taskLines = [...tasks]
    .sort((a, b) => Number(a.status) - Number(b.status) || (a.due_date || '9999').localeCompare(b.due_date || '9999'))
    .slice(0, MAX_TASKS)
    .map((t) => {
      const parts = [`${t.status ? 'done' : 'open'}: "${t.title}"`]
      if (t.due_date) {
        const overdue = !t.status && t.due_date < today ? ' (overdue)' : ''
        parts.push(`due ${t.due_date}${t.time_slot ? ` ${t.time_slot.slice(0, 5)}` : ''}${overdue}`)
      }
      if (t.priority) parts.push(`priority ${t.priority}`)
      if (t.kanban_status) parts.push(`board ${t.kanban_status}`)
      if (t.project_id) parts.push(`project ${projectName.get(t.project_id) || 'unknown'}`)
      if (t.parent_id) parts.push(`subtask of "${titleOf.get(t.parent_id) || 'unknown'}"`)
      return `- ${parts.join(' | ')}`
    })

  // Tracked time per day over the last 30 days.
  const since = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29))
  const perDay = {}
  logs.forEach((log) => {
    if (log.logged_date >= since) perDay[log.logged_date] = (perDay[log.logged_date] || 0) + (log.duration_seconds || 0)
  })
  const days = Object.keys(perDay).sort()
  const total = days.reduce((sum, d) => sum + perDay[d], 0)
  const openCount = tasks.filter((t) => !t.status).length

  const noteLines = notes.slice(0, MAX_NOTES).map((n) => {
    const head = [n.kind, n.title && `"${n.title}"`, n.projects?.name && `project ${n.projects.name}`, n.tags?.map((t) => `#${t}`).join(' '), n.source_url]
      .filter(Boolean)
      .join(' | ')
    const body = n.content.length > NOTE_PREVIEW ? `${n.content.slice(0, NOTE_PREVIEW)}…` : n.content
    return `- ${head}\n  ${body.replace(/\s+/g, ' ')}`
  })

  const emailLines = (emails || []).slice(0, MAX_EMAILS).map((m, idx) => {
    const bodyText = (m.body || m.snippet || '').replace(/\s+/g, ' ').trim()
    const body = bodyText.length > EMAIL_PREVIEW ? `${bodyText.slice(0, EMAIL_PREVIEW)}…` : bodyText
    return `- [Mail #${idx + 1}] From: ${m.sender} | Subject: "${m.subject}" | Date: ${m.date}\n  ${body}`
  })

  const reminderLines = (reminders || []).slice(0, 50).map((r) => {
    const parts = [`"${r.title}"`, `${r.reminder_date} ${r.reminder_time?.slice(0, 5) || ''}`.trim()]
    if (r.category) parts.push(`category: ${r.category}`)
    if (r.location) parts.push(`location: ${r.location}`)
    if (r.people) parts.push(`people: ${r.people}`)
    return `- ${parts.join(' | ')}`
  })

  return [
    "You are the assistant inside Planning, the user's personal planner and research workspace for hardware, firmware and web projects.",
    'Answer questions about their tasks, projects, tracked time, research notes, reminders and recent emails (last 5 days) using only the data below and any files attached to the message. If they do not answer the question, say so plainly.',
    'When asked to summarize daily emails, read a specific email, or extract tasks, dates or meetings from emails, inspect the Recent Emails section carefully and report the exact sender, subject, dates and actionable items.',
    'For questions, be brief: plain text and short "- " lists, no emoji. When asked to write, organize, summarize or convert something, use Markdown (headings, lists, tables, code blocks) as the content needs.',
    '',
    `Now: ${now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (${Intl.DateTimeFormat().resolvedOptions().timeZone}). Today's date is ${today}.`,
    '',
    `Projects (${projects.length}):`,
    ...projects.map((p) => `- ${p.name} [${p.status || 'active'}]`),
    '',
    `Tasks (${tasks.length} total, ${openCount} open${tasks.length > MAX_TASKS ? `, first ${MAX_TASKS} listed` : ''}):`,
    ...taskLines,
    '',
    `Reminders (${reminders.length}):`,
    ...(reminderLines.length ? reminderLines : ['- none']),
    '',
    `Tracked time, last 30 days (total ${formatDuration(total)}, hh:mm:ss):`,
    ...days.map((d) => `- ${d}: ${formatDuration(perDay[d])}`),
    '',
    `Research notes (${notes.length}, newest first${notes.length > MAX_NOTES ? `, latest ${MAX_NOTES} shown` : ''}, long ones shortened):`,
    ...(noteLines.length ? noteLines : ['- none']),
    '',
    `Recent emails (last 5 days, ${emails.length} loaded):`,
    ...(emailLines.length ? emailLines : ['- none (no mail account connected or no emails in the last 5 days)']),
  ].join('\n')
}

async function sendAnthropic({ apiKey, model, system, messages, onText, signal }) {
  // Loaded on first use so the SDK stays out of the main bundle.
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // BYOK: the user's own key goes from their browser to Anthropic only.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
  const current = /^claude-[a-z]+-5/.test(model)
  // Server-side refusal fallback where the "default" mode is supported.
  const fallback = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model)

  const stream = client.beta.messages.stream(
    {
      model,
      max_tokens: 16000,
      system,
      // Earlier replies go back with their original content blocks (thinking
      // included), as the API expects.
      messages: messages.map((m) => ({ role: m.role, content: m.blocks || m.text })),
      ...(current && { output_config: { effort: 'medium' } }),
      ...(fallback && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    },
    { signal }
  )
  stream.on('text', (_delta, snapshot) => onText(snapshot))
  const message = await stream.finalMessage()
  if (message.stop_reason === 'refusal') {
    throw new Error('The model declined to answer this request.')
  }
  const text = message.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
  return { text, blocks: message.content }
}

async function sendOpenAI({ apiKey, model, system, messages, onText, signal }) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.text }))],
    }),
    signal,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message || `Request failed (${res.status})`), { status: res.status })
  }
  const text = data?.choices?.[0]?.message?.content || ''
  onText(text)
  return { text }
}

// Free-tier Gemini models are often briefly overloaded: they answer 503/429 or
// hang before the first byte. Such a model is skipped for the next one.
const GEMINI_CONNECT_TIMEOUT = 20000

async function openGemini({ apiKey, model, action, body, signal }) {
  const attempt = new AbortController()
  const abort = () => attempt.abort()
  signal?.addEventListener('abort', abort)
  const timer = setTimeout(abort, GEMINI_CONNECT_TIMEOUT)
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${action}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body,
        signal: attempt.signal,
      }
    )
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      // A bad key comes back as 400 API_KEY_INVALID; report it like a 401.
      const badKey = data?.error?.details?.some((d) => d.reason === 'API_KEY_INVALID')
      throw Object.assign(new Error(data?.error?.message || `Request failed (${res.status})`), {
        status: badKey ? 401 : res.status,
      })
    }
    return res
  } catch (err) {
    if (signal?.aborted) throw err
    // Our own connect timeout fired: treat it like an overloaded model.
    throw attempt.signal.aborted ? Object.assign(new Error('Google Gemini did not answer in time.'), { status: 503 }) : err
  } finally {
    clearTimeout(timer)
  }
}

/** The chosen Gemini model first, then the other Gemini models as fallbacks. */
export const geminiModels = (model) => [model, ...PROVIDERS.gemini.models.filter((m) => m !== model)]

/**
 * POST `models/<model>:<action>` to the Gemini API, moving on to the next of
 * `models` while one is overloaded. Resolves to the successful Response.
 */
export async function geminiFetch({ apiKey, models, action, body, signal }) {
  for (const [i, model] of models.entries()) {
    try {
      return await openGemini({ apiKey, model, action, body, signal })
    } catch (err) {
      const retryable = err.status === 503 || err.status === 429 || err.status === 404 || err.status === 400
      if (!retryable || i === models.length - 1) throw err
    }
  }
}

async function sendGemini({ apiKey, model, system, messages, onText, signal }) {
  const body = JSON.stringify({
    system_instruction: { parts: [{ text: system }] },
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] })),
  })
  const res = await geminiFetch({ apiKey, models: geminiModels(model), action: 'streamGenerateContent?alt=sse', body, signal })

  // Server-sent events: every `data:` line carries the next piece of the reply.
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let text = ''
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    const lines = (buffer + value).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const candidate = JSON.parse(line.slice(5)).candidates?.[0]
      if (candidate?.finishReason === 'SAFETY') throw new Error('The model declined to answer this request.')
      text += (candidate?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('')
      onText(text)
    }
  }
  return { text }
}

const SENDERS = { anthropic: sendAnthropic, gemini: sendGemini, openai: sendOpenAI }

/**
 * Send the conversation ([{ role, text, blocks? }]) with the user's key.
 * Anthropic and Gemini replies stream into onText; OpenAI replies arrive in
 * one piece. Resolves to { text, blocks? }.
 */
export function sendChat({ apiKey, ...rest }) {
  return SENDERS[providerFor(apiKey)]({ apiKey, ...rest })
}

/** A readable message for a failed request (errors carry the HTTP status). */
export function describeError(err) {
  const status = err?.status
  if (status === 401) return 'The API key was rejected. Check it in Settings.'
  if (status === 403) return 'This key is not allowed to use the selected model.'
  if (status === 404) return 'The model was not found. Check the model name in Settings.'
  if (status === 429) return 'Rate limit reached. Wait a moment, then try again.'
  if (status >= 500) return 'The provider is having trouble right now. Try again shortly.'
  return err?.message || 'Something went wrong. Try again.'
}
