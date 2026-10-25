import { supabase } from './supabaseClient'
import { geminiFetch, geminiModels, localDate } from './assistant'
import { TASKS_CHANGED } from './utils'

/**
 * Voice commands: a recorded command goes to Gemini as audio together with
 * the user's projects and open tasks; Gemini returns a plan (complete these
 * tasks, create those) plus a short spoken reply. The plan is applied to
 * Supabase and can be undone. Replies are spoken with Gemini text-to-speech,
 * or the browser's own voice when that is unavailable.
 */

// ponytail: every open task rides along in the prompt; past a few hundred,
// send only the tasks of the projects the user names.
const MAX_TASKS = 300
const SAMPLE_RATE = 16000
const TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-2.5-flash-preview-tts']
const TTS_VOICE = 'Kore'

// Spoken right away while the command is being worked on (cached per language).
const ACKS = { tr: 'Tamamdır, hemen hallediyorum.', en: 'Got it, on it.' }
// Earlier turns of a conversation sent along with each new one.
const HISTORY_TURNS = 6

// --- Per-device voice settings (microphone access is per device too) --------

const SETTINGS_KEY = 'planning.voice.settings'
export const VOICE_SETTINGS_CHANGED = 'planning:voice-settings'

/** { conversation, wakeWord }: keep listening after replies; listen for "Hey Planning". */
export function voiceSettings() {
  try {
    return { conversation: false, wakeWord: false, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) }
  } catch {
    return { conversation: false, wakeWord: false }
  }
}

export function saveVoiceSettings(changes) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...voiceSettings(), ...changes }))
  } catch {
    /* storage blocked: the setting cannot be kept */
  }
  window.dispatchEvent(new Event(VOICE_SETTINGS_CHANGED))
}

const PLAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    language: { type: 'STRING', description: 'BCP-47 code of the spoken language, e.g. tr-TR' },
    actions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING', enum: ['complete_task', 'create_task'] },
          task_id: { type: 'STRING', nullable: true },
          project_id: { type: 'STRING', nullable: true },
          title: { type: 'STRING', nullable: true },
          due_date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD' },
          completed: { type: 'BOOLEAN', nullable: true },
        },
        required: ['type'],
      },
    },
    reply: { type: 'STRING' },
    end_conversation: { type: 'BOOLEAN', nullable: true },
  },
  required: ['transcript', 'language', 'actions', 'reply'],
}

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/**
 * Turn a MediaRecorder blob (WebM or Ogg Opus, depending on the browser) into
 * a 16 kHz mono WAV, a format Gemini accepts everywhere. Resolves to base64.
 */
export async function recordingToWav(blob, audioContext) {
  const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer())
  if (decoded.duration < 0.6) throw new Error("I didn't catch that. Hold on a little longer and speak again.")
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * SAMPLE_RATE), SAMPLE_RATE)
  const source = offline.createBufferSource()
  source.buffer = decoded
  source.connect(offline.destination)
  source.start()
  const samples = (await offline.startRendering()).getChannelData(0)

  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const ascii = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true) // PCM header size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  ascii(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true))
  return blobToBase64(new Blob([view], { type: 'audio/wav' }))
}

/** The user's projects and open tasks, fetched fresh for each command. */
export async function loadVoiceContext(userId) {
  const [projects, tasks] = await Promise.all([
    supabase.from('projects').select('id, name').order('created_at', { ascending: true }),
    supabase
      .from('tasks')
      .select('id, title, project_id, due_date, kanban_status')
      .eq('user_id', userId)
      .eq('status', false)
      .order('created_at', { ascending: true }),
  ])
  if (projects.error) throw projects.error
  if (tasks.error) throw tasks.error
  return { projects: projects.data || [], openTasks: tasks.data || [] }
}

function buildPrompt({ projects, openTasks, now = new Date() }) {
  const projectName = new Map(projects.map((p) => [p.id, p.name]))
  // Relative labels spare the model the date arithmetic ("what is due tomorrow?").
  const today = localDate(now)
  const tomorrow = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  const due = (date) =>
    !date ? 'none' : date === today ? `${date} (today)` : date === tomorrow ? `${date} (tomorrow)` : date < today ? `${date} (overdue)` : date
  return [
    "You turn a spoken command into task changes for the user's planner.",
    `Today is ${now.toLocaleDateString('en-US', { weekday: 'long' })}, ${localDate(now)} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`,
    '',
    'Projects (id | name):',
    ...(projects.length ? projects.map((p) => `- ${p.id} | ${p.name}`) : ['- none']),
    '',
    'Open tasks (id | project | title | due):',
    ...(openTasks.length
      ? openTasks
          .slice(0, MAX_TASKS)
          .map((t) => `- ${t.id} | ${projectName.get(t.project_id) || 'no project'} | ${t.title} | ${due(t.due_date)}`)
      : ['- none']),
    '',
    'Rules:',
    '- Every piece of work the user mentions becomes exactly one action. Do not skip any.',
    '- Finished work: if an open task of that project means the same thing (any language, any wording), return complete_task with its id. Otherwise return create_task with completed=true and due_date=today.',
    '- Planned work: return create_task with completed=false and due_date resolved from words like today, tomorrow or next Monday. If an open task already means that work, return no action for it and say it is already planned. complete_task is only for work the user says is finished.',
    '- project_id: the project whose NAME the user says, allowing spelling, accent and language variants (for example "Aktüatör" is "Actuator"). Never pick a project because its topic is similar. If no project has that name, use null.',
    "- Write new task titles short and in the user's language.",
    '- Questions (what is due today, what is left in a project): answer from the lists above in reply, naming every matching task (for example every open task due that day, whichever project), and return no actions.',
    '- Never invent work the user did not mention. If nothing is actionable or answerable, return no actions and ask what to do.',
    "- reply: one to three short spoken sentences in the user's language. For actions use past tense and describe exactly the returned actions and nothing else. If a named project was not found, say so and that the tasks were added without a project.",
    '- This can be a conversation: earlier turns come first. Resolve words like "that task" or "the same project" from them, and never repeat an action an earlier turn already returned (the lists above are current).',
    "- end_conversation: true only when the user signals they are finished (thanks, that's all, bye).",
  ].join('\n')
}

/**
 * Ask Gemini to understand the recording. `history` holds the earlier plans of
 * this conversation, oldest first. Resolves to the plan object.
 */
export async function planVoiceCommand({ apiKey, model, audio, context, history = [], signal }) {
  const res = await geminiFetch({
    apiKey,
    models: geminiModels(model),
    action: 'generateContent',
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: buildPrompt(context) }] },
      contents: [
        ...history.slice(-HISTORY_TURNS).flatMap((turn) => [
          { role: 'user', parts: [{ text: turn.transcript }] },
          { role: 'model', parts: [{ text: JSON.stringify(turn) }] },
        ]),
        { role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: audio } }] },
      ],
      generationConfig: { responseMimeType: 'application/json', responseSchema: PLAN_SCHEMA },
    }),
  })
  const data = await res.json()
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('')
  if (!text) throw new Error("I couldn't understand that. Please try again.")
  return JSON.parse(text)
}

/**
 * Apply a plan. Model output is checked before it touches the database: only
 * listed open tasks can be completed, and new tasks get a valid project (or
 * none), a trimmed title and a well-formed date. Resolves to { results, undo,
 * error? }; `undo` reverses whatever was applied, even after a partial failure.
 */
export async function applyPlan({ plan, userId, projects, openTasks }) {
  const projectsById = new Map(projects.map((p) => [p.id, p]))
  const open = new Map(openTasks.map((t) => [t.id, t]))
  const results = []
  const undo = []

  try {
    for (const action of plan.actions || []) {
      if (action.type === 'complete_task') {
        const task = open.get(action.task_id)
        if (!task) continue
        const { error } = await supabase
          .from('tasks')
          .update({ status: true, ...(task.project_id && { kanban_status: 'done' }) })
          .eq('id', task.id)
        if (error) throw error
        open.delete(task.id)
        undo.push({ id: task.id, restore: { status: false, kanban_status: task.kanban_status } })
        results.push({ kind: 'completed', title: task.title, project: projectsById.get(task.project_id)?.name })
      } else if (action.type === 'create_task') {
        const title = action.title?.trim().slice(0, 200)
        if (!title) continue
        const project = projectsById.get(action.project_id) || null
        const done = action.completed === true
        const due = /^\d{4}-\d{2}-\d{2}$/.test(action.due_date || '') ? action.due_date : done ? localDate(new Date()) : null
        const { data, error } = await supabase
          .from('tasks')
          .insert({
            user_id: userId,
            project_id: project?.id ?? null,
            title,
            due_date: due,
            status: done,
            kanban_status: done ? 'done' : 'todo',
            priority: 'medium',
          })
          .select('id')
          .single()
        if (error) throw error
        undo.push({ id: data.id, remove: true })
        results.push({ kind: done ? 'logged' : 'created', title, project: project?.name, due })
      }
    }
    return { results, undo }
  } catch (error) {
    return { results, undo, error }
  } finally {
    if (results.length) window.dispatchEvent(new Event(TASKS_CHANGED))
  }
}

/** Reverse an applied plan, newest change first. */
export async function undoPlan(undo) {
  for (const step of [...undo].reverse()) {
    const query = step.remove
      ? supabase.from('tasks').delete().eq('id', step.id)
      : supabase.from('tasks').update(step.restore).eq('id', step.id)
    const { error } = await query
    if (error) throw error
  }
  window.dispatchEvent(new Event(TASKS_CHANGED))
}

// --- Speech output ---------------------------------------------------------

let playing = null

/** Stop whatever is being said. */
export function stopSpeaking() {
  try {
    playing?.stop()
  } catch {
    /* already stopped */
  }
  playing = null
  window.speechSynthesis?.cancel()
}

async function synthesize(apiKey, text) {
  const res = await geminiFetch({
    apiKey,
    models: TTS_MODELS,
    action: 'generateContent',
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
      },
    }),
  })
  const part = (await res.json())?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)
  if (!part) throw new Error('No audio returned')
  return { mimeType: part.inlineData.mimeType, data: part.inlineData.data }
}

async function toAudioBuffer(ctx, { mimeType, data }) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  if (!/^audio\/L16/i.test(mimeType)) return ctx.decodeAudioData(bytes.buffer)
  // Raw 16-bit PCM (older TTS models): audio/L16;codec=pcm;rate=24000
  const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24000
  const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1)
  const buffer = ctx.createBuffer(1, pcm.length, rate)
  buffer.getChannelData(0).set(Float32Array.from(pcm, (s) => s / 0x8000))
  return buffer
}

/** Play synthesized audio. Resolves when it has finished (or was stopped). */
export async function playAudio(ctx, audio) {
  // A context the browser keeps suspended (no tap yet) would never end.
  if (ctx.state !== 'running') throw new Error('Audio output is blocked')
  const buffer = await toAudioBuffer(ctx, audio)
  stopSpeaking()
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(ctx.destination)
  playing = source
  return new Promise((resolve) => {
    source.onended = resolve
    source.start()
  })
}

function speakWithBrowser(text, lang) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) return resolve()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = lang
    utterance.onend = utterance.onerror = resolve
    // Some systems have no voices and never fire either event.
    setTimeout(resolve, 2000 + text.length * 90)
    window.speechSynthesis.speak(utterance)
  })
}

/** Say `text` with Gemini's voice, falling back to the browser's voice. Resolves when done. */
export async function speak({ ctx, apiKey, text, lang }) {
  if (!text) return
  try {
    await playAudio(ctx, await synthesize(apiKey, text))
  } catch {
    await speakWithBrowser(text, lang)
  }
}

/** Two soft rising notes: "I'm listening". Resolves when they have played. */
export function chime(ctx) {
  if (ctx.state !== 'running') return Promise.resolve()
  const t = ctx.currentTime
  const gain = ctx.createGain()
  gain.connect(ctx.destination)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28)
  ;[880, 1320].forEach((frequency, i) => {
    const osc = ctx.createOscillator()
    osc.frequency.value = frequency
    osc.connect(gain)
    osc.start(t + i * 0.09)
    osc.stop(t + 0.3)
  })
  return new Promise((resolve) => setTimeout(resolve, 320))
}

/** The short "on it" acknowledgement, synthesized once and kept in this browser. */
export async function acknowledgement(apiKey, lang) {
  const key = `planning.voice.ack.${lang}`
  try {
    const cached = JSON.parse(localStorage.getItem(key))
    if (cached?.data) return cached
  } catch {
    /* unreadable cache: synthesize again */
  }
  const audio = await synthesize(apiKey, ACKS[lang] || ACKS.en)
  try {
    localStorage.setItem(key, JSON.stringify(audio))
  } catch {
    /* storage full or blocked: keep it for this play only */
  }
  return audio
}

export const ackText = (lang) => ACKS[lang] || ACKS.en
