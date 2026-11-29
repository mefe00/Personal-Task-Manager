import { supabase } from './supabaseClient'
import { geminiFetch, geminiModels, localDate } from './assistant'
import { saveNote, escapeHtml } from './notes'
import { TASKS_CHANGED } from './utils'

/**
 * Voice Assistant & Long-Form Speech Analysis Engine (Workflows 4, 5 & 6)
 *
 * Capabilities:
 *  - Natural Turkish & English TTS via Gemini 2.5 Flash Preview TTS with
 *    prosody-aware browser Neural/Natural voice fallback.
 *  - Custom assistant name ("Hey Muzaffer", "Hey Planning", etc.).
 *  - 8-category intent classification (chat, question, info, task, note,
 *    reminder, diary, analysis) — normal greetings/chat never trigger task creation.
 *  - Long-form (~1 hour) chunked audio + transcript recording.
 *  - 3-part analysis output on Send:
 *      1. Digital Diary (only when enabled in Settings AND user explicitly starts a diary narrative)
 *      2. Structured Conversation Analysis (7 dimensions)
 *      3. 4-State Task Extraction & Reminder Proposals with mandatory user confirmation.
 */

const MAX_TASKS = 300
const SAMPLE_RATE = 16000
const TTS_MODELS = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts']

export const TTS_VOICES = [
  { id: 'Aoede', label: 'Aoede (Doğal & Akıcı Kadın)' },
  { id: 'Kore', label: 'Kore (Net & Dengeli Kadın)' },
  { id: 'Puck', label: 'Puck (Doğal & Samimi Erkek)' },
  { id: 'Charon', label: 'Charon (Sakin & Derin Erkek)' },
  { id: 'Fenrir', label: 'Fenrir (Dinamik Erkek)' },
]

export const INTENT_LABELS = {
  chat: 'Normal Sohbet',
  question: 'Soru Sorma',
  info: 'Bilgi Alma',
  task: 'Görev Yönetimi',
  note: 'Not Oluşturma',
  reminder: 'Hatırlatma Oluşturma',
  diary: 'Günlük Anlatımı',
  analysis: 'Analiz Talebi',
}

export const TASK_CATEGORY_LABELS = {
  completed: 'Tamamlanan Görev',
  in_progress: 'Devam Eden Görev',
  future: 'Gelecekte Yapılacak Görev',
  scheduled: 'Belirli Tarihli Görev',
}

const HISTORY_TURNS = 6
const SETTINGS_KEY = 'planning.voice.settings'
const DIARY_STORAGE_KEY = 'planning.digital.diary.entries'
export const VOICE_SETTINGS_CHANGED = 'planning:voice-settings'
export const DIARY_CHANGED_EVENT = 'planning:diary-changed'
export const REMINDERS_CHANGED_EVENT = 'planning:reminders-changed'

/**
 * Per-device & user voice settings:
 *  - assistantName: Custom name for wake word ("Hey <assistantName>")
 *  - ttsVoice: Gemini natural voice ID
 *  - speechRate: Speech rhythm multiplier (0.85 - 1.15)
 *  - conversation: Keep listening after replies
 *  - wakeWord: Listen for "Hey <assistantName>"
 *  - digitalDiaryEnabled: Allow generating Digital Diary when user narrates their day
 */
export function voiceSettings() {
  try {
    return {
      assistantName: 'Planning',
      ttsVoice: 'Aoede',
      speechRate: 1.0,
      conversation: false,
      wakeWord: false,
      digitalDiaryEnabled: true,
      ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'),
    }
  } catch {
    return {
      assistantName: 'Planning',
      ttsVoice: 'Aoede',
      speechRate: 1.0,
      conversation: false,
      wakeWord: false,
      digitalDiaryEnabled: true,
    }
  }
}

export function saveVoiceSettings(changes) {
  const next = { ...voiceSettings(), ...changes }
  if (typeof next.assistantName === 'string') {
    next.assistantName = next.assistantName.trim() || 'Planning'
  }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(VOICE_SETTINGS_CHANGED))
  return next
}

// --- Digital Diary Persistence & PDF Export (5.1 Output 1) ------------------

export function getDiaryEntries() {
  try {
    return JSON.parse(localStorage.getItem(DIARY_STORAGE_KEY) || '[]')
  } catch {
    return []
  }
}

export function saveDiaryEntry({ title, content, date = new Date().toISOString(), transcript = '' }) {
  if (!content?.trim()) return null
  const entry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title: title?.trim() || `Dijital Günlük — ${new Date(date).toLocaleDateString('tr-TR')}`,
    content: content.trim(),
    transcript: transcript.trim(),
    created_at: date,
  }
  const next = [entry, ...getDiaryEntries()]
  try {
    localStorage.setItem(DIARY_STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(DIARY_CHANGED_EVENT))
  return entry
}

export function deleteDiaryEntry(id) {
  const next = getDiaryEntries().filter((e) => e.id !== id)
  try {
    localStorage.setItem(DIARY_STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(DIARY_CHANGED_EVENT))
}

export function exportDiaryAsPdf(entry) {
  if (!entry) return
  const title = entry.title || 'Dijital Günlük'
  const dateStr = entry.created_at
    ? new Date(entry.created_at).toLocaleString('tr-TR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
  const paragraphs = String(entry.content || '')
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('')

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 22mm 20mm; }
    body {
      font-family: Georgia, 'Times New Roman', serif;
      color: #1d1d1f;
      line-height: 1.8;
      font-size: 14.5px;
      margin: 0;
    }
    header {
      border-bottom: 1px solid #d2d2d7;
      padding-bottom: 14px;
      margin-bottom: 24px;
    }
    h1 {
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
      font-size: 24px;
      margin: 0 0 6px 0;
      color: #1d1d1f;
    }
    .date {
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
      font-size: 12px;
      color: #6e6e73;
    }
    p { margin: 0 0 16px 0; text-align: justify; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(title)}</h1>
    <div class="date">${escapeHtml(dateStr)}</div>
  </header>
  <main>${paragraphs}</main>
</body>
</html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)

  const doc = iframe.contentWindow?.document
  if (!doc) {
    document.body.removeChild(iframe)
    return
  }
  doc.open()
  doc.write(html)
  doc.close()

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
      }, 1500)
    }
  }, 250)
}

// --- Structured Schema for Voice Commands & Long Analysis -------------------

const VOICE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    language: { type: 'STRING', description: 'BCP-47 code, e.g. tr-TR or en-US' },
    intent: {
      type: 'STRING',
      enum: ['chat', 'question', 'info', 'task', 'note', 'reminder', 'diary', 'analysis'],
    },
    is_diary_narrative: {
      type: 'BOOLEAN',
      description:
        'TRUE ONLY if the user explicitly started with or stated an expression like "Bugün günümü anlatıyorum" / "Günlüğümü anlatıyorum". Otherwise FALSE.',
    },
    reply: {
      type: 'STRING',
      description: 'Natural, fluent spoken response in the user language. For tasks/reminders, ask for confirmation.',
    },
    clarification_needed: {
      type: 'STRING',
      nullable: true,
      description: 'If a date/time or task detail is ambiguous, ask the user for clarification here.',
    },
    diary: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        title: { type: 'STRING' },
        content: { type: 'STRING' },
      },
    },
    analysis: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        main_topics: { type: 'ARRAY', items: { type: 'STRING' } },
        key_developments: { type: 'ARRAY', items: { type: 'STRING' } },
        decisions_made: { type: 'ARRAY', items: { type: 'STRING' } },
        important_info: { type: 'ARRAY', items: { type: 'STRING' } },
        projects_worked_on: { type: 'ARRAY', items: { type: 'STRING' } },
        problems_mentioned: { type: 'ARRAY', items: { type: 'STRING' } },
        future_plans: { type: 'ARRAY', items: { type: 'STRING' } },
      },
    },
    task_proposals: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          category: {
            type: 'STRING',
            enum: ['completed', 'in_progress', 'future', 'scheduled'],
          },
          action: {
            type: 'STRING',
            enum: ['update_existing_task', 'create_new_task'],
          },
          existing_task_id: { type: 'STRING', nullable: true },
          project_id: { type: 'STRING', nullable: true },
          project_name: { type: 'STRING', nullable: true },
          title: { type: 'STRING' },
          due_date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD' },
          confirmation_question: { type: 'STRING' },
        },
        required: ['category', 'action', 'title', 'confirmation_question'],
      },
    },
    reminder_proposals: {
      type: 'ARRAY',
      items: {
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
          needs_clarification: { type: 'BOOLEAN', nullable: true },
          confirmation_question: { type: 'STRING' },
        },
        required: ['title', 'confirmation_question'],
      },
    },
    note_proposals: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          content: { type: 'STRING' },
          project_id: { type: 'STRING', nullable: true },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['title', 'content'],
      },
    },
    end_conversation: { type: 'BOOLEAN', nullable: true },
  },
  required: [
    'transcript',
    'language',
    'intent',
    'is_diary_narrative',
    'reply',
    'task_proposals',
    'reminder_proposals',
    'note_proposals',
  ],
}

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/**
 * Convert a short recording blob into a 16 kHz mono WAV base64 string.
 */
export async function recordingToWav(blob, audioContext) {
  const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer())
  if (decoded.duration < 0.45) {
    throw new Error('Ses çok kısa oldu. Lütfen tekrar konuşun.')
  }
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
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true))
  return blobToBase64(new Blob([view], { type: 'audio/wav' }))
}

/**
 * Convert a compressed MediaRecorder blob (WebM/Opus or MP4) directly to base64
 * for long-form recordings without expanding it into a huge uncompressed WAV.
 */
export async function blobToInlineAudio(blob) {
  const mimeType = (blob.type || 'audio/webm').split(';')[0] || 'audio/webm'
  const data = await blobToBase64(blob)
  return { mimeType, data }
}

/** Fetch the user's projects and tasks fresh for voice context. */
export async function loadVoiceContext(userId) {
  const [projects, tasks] = await Promise.all([
    supabase.from('projects').select('id, name, status').eq('user_id', userId).order('created_at', { ascending: true }),
    supabase
      .from('tasks')
      .select('id, title, project_id, due_date, status, kanban_status')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
  ])
  if (projects.error) throw projects.error
  if (tasks.error) throw tasks.error
  const allTasks = tasks.data || []
  return {
    projects: projects.data || [],
    openTasks: allTasks.filter((t) => !t.status),
    allTasks,
  }
}

function buildVoiceSystemPrompt({
  projects,
  openTasks,
  assistantName = 'Planning',
  digitalDiaryEnabled = true,
  isLongMode = false,
  now = new Date(),
}) {
  const projectName = new Map(projects.map((p) => [p.id, p.name]))
  const today = localDate(now)
  const tomorrow = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))

  // Build upcoming 7 days reference table so relative day names ("Salı günü", "Cuma günü") resolve accurately
  const upcomingDays = []
  for (let d = 0; d <= 7; d++) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d)
    const labelTr = dt.toLocaleDateString('tr-TR', { weekday: 'long' })
    const labelEn = dt.toLocaleDateString('en-US', { weekday: 'long' })
    upcomingDays.push(`${localDate(dt)} = ${labelTr} (${labelEn})${d === 0 ? ' [BUGÜN/TODAY]' : d === 1 ? ' [YARIN/TOMORROW]' : ''}`)
  }

  const due = (date) =>
    !date
      ? 'tarihsiz'
      : date === today
        ? `${date} (bugün)`
        : date === tomorrow
          ? `${date} (yarın)`
          : date < today
            ? `${date} (gecikmiş)`
            : date

  return [
    `Sen kullanıcının Planning uygulamasındaki kişisel sesli AI asistanısın. Senin ismin: "${assistantName}".`,
    `Şu anki tarih ve saat: ${now.toLocaleString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`,
    'Yakın Günlerin Tarih Tablosu:',
    ...upcomingDays.map((line) => `- ${line}`),
    '',
    'Kullanıcının Projeleri (id | isim):',
    ...(projects.length ? projects.map((p) => `- ${p.id} | ${p.name}`) : ['- proje yok']),
    '',
    'Açık Görevler (id | proje | başlık | durum | tarih):',
    ...(openTasks.length
      ? openTasks
          .slice(0, MAX_TASKS)
          .map(
            (t) =>
              `- ${t.id} | ${projectName.get(t.project_id) || 'genel'} | ${t.title} | ${t.kanban_status || 'todo'} | ${due(t.due_date)}`
          )
      : ['- açık görev yok']),
    '',
    'KESİN KURALLAR:',
    '1. NİYET AYRIŞTIRMA (intent):',
    '   - Kullanıcı sadece selam verdiyse ("Merhaba", "Selam", "Nasılsın?", "Hey ' + assistantName + '") veya normal sohbet ediyorsa intent="chat" seç.',
    '   - intent="chat", "question", "info" veya "analysis" olduğunda KESİNLİKLE hiçbir görev (task_proposals=[]), not (note_proposals=[]) veya hatırlatıcı (reminder_proposals=[]) OLUŞTURMA! Her konuşmayı bir iş emri gibi değerlendirme.',
    '   - Kullanıcı soru sorduğunda ("Bugün ne işim var?", "Actuator projesinde ne kaldı?") intent="question" seç ve listedeki gerçek verilerden doğal bir dille yanıtla.',
    '',
    '2. GÖREV VE YAPILAN İŞLERİN AYRIŞTIRILMASI (task_proposals):',
    '   - Konuşmada bahsedilen görevleri şu 4 durumdan (category) birine ayır:',
    '     a) "completed": Tamamlanan görevler (ör. "Bugün Actuator projesindeki CAN haberleşmesini tamamladım").',
    '     b) "in_progress": Devam eden / üzerinde çalışılan görevler (ör. "CRM projesini büyük ölçüde bitirdim / üzerinde çalışıyorum").',
    '     c) "future": Gelecekte yapılacak (kesin tarihi olmayan) görevler.',
    '     d) "scheduled": Belirli bir tarihte yapılması gereken görevler (ör. "Yarın Actuator projesindeki PCB tasarımını tamamlamam gerekiyor").',
    '   - MEVCUT GÖREVLERLE KARŞILAŞTIRMA:',
    '     Eğer bahsedilen görev ilgili projede (veya açık görevlerde) zaten varsa TEKRAR OLUŞTURMA! action="update_existing_task" ve existing_task_id=<id> döndür.',
    '     Eğer görev listede yoksa action="create_new_task" döndür.',
    '   - Proje eşleştirmesi: Kullanıcının söylediği proje adını (telaffuz/Türkçe-İngilizce farklarını gözeterek, örn. "Aktüatör" = "Actuator", "CRM" = "CRM") listedeki projeyle eşleştir. Eşleşen proje yoksa project_id=null bırak.',
    '   - ONAY SORUSU (confirmation_question & reply): Her görev önerisi için kullanıcıya kibarca onay sor (ör. "Yarın için Actuator projesine PCB tasarımını tamamlama görevini eklememi ister misin?").',
    '',
    '3. HATIRLATICI TESPİTİ (reminder_proposals):',
    '   - Konuşmada geçen toplantı, buluşma, randevu, tarih/saat/lokasyon ifadelerini tespit et (ör. "Salı günü saat 14:00\'te kız arkadaşımla buluşacağım", "Yarın saat 10:00\'da toplantım var").',
    '   - Tarih ve saati Yakın Günlerin Tarih Tablosuna göre YYYY-MM-DD ve HH:MM (24 saat) olarak ayrıştır ("saat 2 gibi" -> "14:00").',
    '   - Eğer tarih veya saat belirsizse ("Yarın çok önemli bir toplantım var" ama saat yok) tahminde bulunma: needs_clarification=true yap ve confirmation_question / reply içinde saatini veya eksik detayı kullanıcıya sor.',
    '',
    '4. DİJİTAL GÜNLÜK (diary) — ÇOK ÖNEMLİ KOŞUL:',
    `   - Dijital Günlük ayarı şu an: ${digitalDiaryEnabled ? 'AKTİF' : 'KAPALI'}.`,
    '   - Kullanıcı konuşmasının başında veya içinde ÖZELLİKLE "Bugün günümü anlatıyorum", "Günlüğümü anlatıyorum" veya benzeri açık bir günlük anlatımı ifadesi KULLANMADIYSA is_diary_narrative=false ve diary=null döndür! Her konuşmada otomatik günlük oluşturma.',
    '   - Yalnızca kullanıcı açıkça gününü anlattığını belirttiyse VE Dijital Günlük aktifse: is_diary_narrative=true yap ve diary nesnesinde konuşmanın tamamını anlam bütünlüğüne göre düzenle, yazım/noktalama ve anlatım bozukluklarını gider, doğal akışı koru, bir insanın kendi günlüğünü yazdığı gibi bütünlüklü bir metin oluştur. Kullanıcının anlatmadığı hiçbir olayı ekleme veya değiştirme.',
    '',
    '5. KONUŞMA ANALİZİ (analysis):',
    isLongMode
      ? '   - Bu uzun süreli bir konuşma kaydıdır. Konuşmanın tamamını analiz ederek analysis nesnesindeki 7 alanı (main_topics, key_developments, decisions_made, important_info, projects_worked_on, problems_mentioned, future_plans) eksiksiz doldur.'
      : '   - Eğer konuşma uzun bir anlatım içeriyorsa veya kullanıcı analiz talep ettiyse (intent="analysis" veya "diary") analysis nesnesini doldur; kısa selamlaşma/komutlarda null bırakabilirsin.',
    '',
    '6. KONUŞMA DİLİ VE DOĞALLIK (reply):',
    '   - reply alanı sesli okunacaktır. Kullanıcının konuştuğu dilde (Türkçe ise akıcı, doğal, noktalama işaretlerine uygun, samimi ve profesyonel bir Türkçe ile) yanıt ver. Robotik ifadeler kullanma.',
  ].join('\n')
}

/**
 * Analyze a spoken voice command or a long-form recording with Gemini.
 * Accepts either inline audio part(s), live transcript text, or both.
 */
export async function planVoiceCommand({
  apiKey,
  model,
  audio,
  audioParts = null,
  liveTranscript = '',
  context,
  history = [],
  isLongMode = false,
  signal,
}) {
  const settings = voiceSettings()
  const systemText = buildVoiceSystemPrompt({
    ...context,
    assistantName: settings.assistantName,
    digitalDiaryEnabled: settings.digitalDiaryEnabled,
    isLongMode,
  })

  const userParts = []
  if (Array.isArray(audioParts) && audioParts.length > 0) {
    audioParts.forEach((part) => {
      if (part?.data) {
        userParts.push({ inlineData: { mimeType: part.mimeType || 'audio/webm', data: part.data } })
      }
    })
  } else if (audio) {
    userParts.push({ inlineData: { mimeType: 'audio/wav', data: audio } })
  }

  if (liveTranscript?.trim()) {
    userParts.push({
      text: `Canlı konuşma transkripti (referans / ses kaydını desteklemek için):\n"${liveTranscript.trim()}"`,
    })
  }

  if (userParts.length === 0) {
    throw new Error('Analiz edilecek ses veya konuşma bulunamadı.')
  }

  const res = await geminiFetch({
    apiKey,
    models: geminiModels(model),
    action: 'generateContent',
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemText }] },
      contents: [
        ...history.slice(-HISTORY_TURNS).flatMap((turn) => [
          { role: 'user', parts: [{ text: turn.transcript || '...' }] },
          { role: 'model', parts: [{ text: JSON.stringify(turn) }] },
        ]),
        { role: 'user', parts: userParts },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: VOICE_RESPONSE_SCHEMA,
      },
    }),
  })

  const data = await res.json()
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('')
  if (!text) throw new Error('Konuşma anlaşılamadı. Lütfen tekrar deneyin.')
  const parsed = JSON.parse(text)

  // Enforce the strict diary rule: never return a diary unless enabled AND explicitly a diary narrative
  if (!settings.digitalDiaryEnabled || !parsed.is_diary_narrative) {
    parsed.diary = null
  }

  // Enforce the strict intent rule: chat/question/info never carry unprompted task creation
  if (parsed.intent === 'chat') {
    parsed.task_proposals = []
    parsed.reminder_proposals = []
    parsed.note_proposals = []
  }

  return parsed
}

/**
 * Apply ONLY the user-approved proposals (tasks, reminders, notes) to Supabase.
 * Nothing runs until the user clicks "Onayla ve Uygula" (Confirm & Apply).
 */
export async function applyApprovedProposals({
  approvedTasks = [],
  approvedReminders = [],
  approvedNotes = [],
  userId,
  projects = [],
  allTasks = [],
}) {
  const projectsById = new Map(projects.map((p) => [p.id, p]))
  const projectsByName = new Map(projects.map((p) => [(p.name || '').trim().toLowerCase(), p]))
  const tasksById = new Map(allTasks.map((t) => [t.id, t]))
  const results = []
  const undo = []

  const resolveProject = (proposal) => {
    if (proposal.project_id && projectsById.has(proposal.project_id)) {
      return projectsById.get(proposal.project_id)
    }
    if (proposal.project_name) {
      const byName = projectsByName.get(proposal.project_name.trim().toLowerCase())
      if (byName) return byName
    }
    return null
  }

  try {
    // 1. Apply approved Task proposals
    for (const item of approvedTasks) {
      const existing =
        (item.existing_task_id && tasksById.get(item.existing_task_id)) ||
        allTasks.find(
          (t) =>
            t.title?.trim().toLowerCase() === item.title?.trim().toLowerCase() &&
            (!item.project_id || t.project_id === item.project_id)
        )

      const isCompleted = item.category === 'completed'
      const isInProgress = item.category === 'in_progress'
      const nextKanban = isCompleted ? 'done' : isInProgress ? 'in_progress' : 'todo'
      const due =
        /^\d{4}-\d{2}-\d{2}$/.test(item.due_date || '')
          ? item.due_date
          : isCompleted
            ? localDate(new Date())
            : null

      if (existing) {
        const patch = {
          status: isCompleted,
          ...(existing.project_id && { kanban_status: nextKanban }),
          ...(due && { due_date: due }),
        }
        const { error } = await supabase.from('tasks').update(patch).eq('id', existing.id)
        if (error) throw error
        undo.push({
          table: 'tasks',
          id: existing.id,
          restore: {
            status: existing.status,
            kanban_status: existing.kanban_status,
            due_date: existing.due_date,
          },
        })
        results.push({
          kind: isCompleted ? 'completed' : 'updated',
          title: existing.title,
          project: projectsById.get(existing.project_id)?.name,
          due: due || existing.due_date,
        })
      } else {
        const title = item.title?.trim().slice(0, 200)
        if (!title) continue
        const project = resolveProject(item)
        const { data, error } = await supabase
          .from('tasks')
          .insert({
            user_id: userId,
            project_id: project?.id ?? null,
            title,
            due_date: due,
            status: isCompleted,
            kanban_status: nextKanban,
            priority: 'medium',
          })
          .select('id')
          .single()
        if (error) throw error
        undo.push({ table: 'tasks', id: data.id, remove: true })
        results.push({
          kind: isCompleted ? 'logged' : 'created',
          title,
          project: project?.name,
          due,
        })
      }
    }

    // 2. Apply approved Reminder proposals
    for (const rem of approvedReminders) {
      const title = rem.title?.trim()
      if (!title) continue
      const reminderDate =
        /^\d{4}-\d{2}-\d{2}$/.test(rem.reminder_date || '')
          ? rem.reminder_date
          : localDate(new Date())
      const reminderTime =
        /^\d{2}:\d{2}/.test(rem.reminder_time || '') ? rem.reminder_time.slice(0, 5) : '09:00'

      // Insert into Supabase reminders table (with localStorage fallback if table not migrated yet)
      const row = {
        user_id: userId,
        title,
        description: rem.description?.trim() || null,
        reminder_date: reminderDate,
        reminder_time: reminderTime,
        location: rem.location?.trim() || null,
        people: rem.people?.trim() || null,
        category: rem.category?.trim() || 'Genel',
        remind_before_minutes: Number.isFinite(Number(rem.remind_before_minutes))
          ? Number(rem.remind_before_minutes)
          : 15,
        status: false,
      }

      const { data, error } = await supabase.from('reminders').insert(row).select('id').single()
      if (!error && data) {
        undo.push({ table: 'reminders', id: data.id, remove: true })
      } else {
        // Also persist in local reminders cache so it works even before SQL migration
        const localKey = `planning.reminders.local.${userId}`
        const current = JSON.parse(localStorage.getItem(localKey) || '[]')
        const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        localStorage.setItem(
          localKey,
          JSON.stringify([{ id: localId, ...row, created_at: new Date().toISOString() }, ...current])
        )
      }
      results.push({
        kind: 'reminder',
        title,
        due: `${reminderDate} ${reminderTime}`,
      })
    }

    // 3. Apply approved Note proposals
    for (const note of approvedNotes) {
      if (!note.content?.trim() && !note.title?.trim()) continue
      const { data, error } = await saveNote({
        userId,
        kind: 'note',
        title: note.title?.trim() || 'Sesli Not',
        content: note.content?.trim() || '',
        project_id: note.project_id || null,
        tags: note.tags || [],
      })
      if (error) throw error
      if (data?.id) {
        undo.push({ table: 'project_notes', id: data.id, remove: true })
      }
      results.push({
        kind: 'note',
        title: note.title || 'Sesli Not',
      })
    }

    return { results, undo }
  } catch (error) {
    return { results, undo, error }
  } finally {
    if (results.some((r) => r.kind !== 'reminder' && r.kind !== 'note')) {
      window.dispatchEvent(new Event(TASKS_CHANGED))
    }
    if (results.some((r) => r.kind === 'reminder')) {
      window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
    }
  }
}

/** Reverse an applied plan, newest change first. */
export async function undoPlan(undo = []) {
  for (const step of [...undo].reverse()) {
    const table = step.table || 'tasks'
    const query = step.remove
      ? supabase.from(table).delete().eq('id', step.id)
      : supabase.from(table).update(step.restore).eq('id', step.id)
    const { error } = await query
    if (error) throw error
  }
  window.dispatchEvent(new Event(TASKS_CHANGED))
  window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
}

// --- Natural Speech Output (4.1) -------------------------------------------

let playing = null
let browserSpeechCancelled = false

/** Stop whatever is currently being spoken. */
export function stopSpeaking() {
  browserSpeechCancelled = true
  try {
    playing?.stop()
  } catch {
    /* already stopped */
  }
  playing = null
  window.speechSynthesis?.cancel()
}

/** Normalize text for natural Turkish prosody and punctuation pauses. */
function prepareTextForSpeech(text = '') {
  return String(text)
    .replace(/[*#_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function synthesize(apiKey, text, voiceName) {
  const cleanText = prepareTextForSpeech(text)
  const chosenVoice = voiceName || voiceSettings().ttsVoice || 'Aoede'
  const res = await geminiFetch({
    apiKey,
    models: TTS_MODELS,
    action: 'generateContent',
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: `Read the following message aloud with a warm, natural, fluent human voice and natural pauses at punctuation:\n\n${cleanText}`,
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: chosenVoice } },
        },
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
  const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24000
  const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1)
  const buffer = ctx.createBuffer(1, pcm.length, rate)
  buffer.getChannelData(0).set(Float32Array.from(pcm, (s) => s / 0x8000))
  return buffer
}

export async function playAudio(ctx, audio, playbackRate = 1.0) {
  if (ctx.state !== 'running') {
    await ctx.resume().catch(() => {})
  }
  if (ctx.state !== 'running') throw new Error('Audio output is blocked')
  const buffer = await toAudioBuffer(ctx, audio)
  stopSpeaking()
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.playbackRate.value = Math.max(0.8, Math.min(1.25, Number(playbackRate) || 1.0))
  source.connect(ctx.destination)
  playing = source
  return new Promise((resolve) => {
    source.onended = resolve
    source.start()
  })
}

async function getBestBrowserVoice(lang = 'tr-TR') {
  if (!window.speechSynthesis) return null
  let voices = window.speechSynthesis.getVoices()
  if (!voices.length) {
    voices = await new Promise((resolve) => {
      const onVoices = () => {
        window.speechSynthesis.removeEventListener('voiceschanged', onVoices)
        resolve(window.speechSynthesis.getVoices())
      }
      window.speechSynthesis.addEventListener('voiceschanged', onVoices)
      setTimeout(() => {
        window.speechSynthesis.removeEventListener('voiceschanged', onVoices)
        resolve(window.speechSynthesis.getVoices())
      }, 600)
    })
  }
  const targetPrefix = (lang || 'tr').toLowerCase().slice(0, 2)
  const matching = voices.filter((v) => v.lang?.toLowerCase().startsWith(targetPrefix))
  if (!matching.length) return voices[0] || null

  // Score voices: prefer Online Natural / Neural / Google / Microsoft Emel/Ahmet/Yelda
  const score = (v) => {
    const name = (v.name || '').toLowerCase()
    let s = 0
    if (name.includes('natural') || name.includes('neural')) s += 50
    if (name.includes('online')) s += 30
    if (name.includes('emel') || name.includes('ahmet') || name.includes('google') || name.includes('yelda')) s += 25
    if (!v.localService) s += 10
    return s
  }
  return [...matching].sort((a, b) => score(b) - score(a))[0]
}

async function speakWithBrowser(text, lang = 'tr-TR', rate = 1.0) {
  if (!window.speechSynthesis) return
  browserSpeechCancelled = false
  const clean = prepareTextForSpeech(text)
  if (!clean) return

  const voice = await getBestBrowserVoice(lang)
  // Split into sentence chunks for natural punctuation pauses and fluid rhythm
  const sentences = clean
    .split(/(?<=[.!?…:;])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)

  for (const sentence of sentences) {
    if (browserSpeechCancelled) break
    await new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(sentence)
      utterance.lang = voice?.lang || (lang.startsWith('tr') ? 'tr-TR' : lang)
      if (voice) utterance.voice = voice
      utterance.rate = Math.max(0.85, Math.min(1.15, Number(rate) || 0.98))
      utterance.pitch = 1.0
      utterance.onend = utterance.onerror = () => setTimeout(resolve, 110)
      setTimeout(resolve, 2500 + sentence.length * 95)
      window.speechSynthesis.speak(utterance)
    })
  }
}

/**
 * Speak `text` aloud using Gemini 2.5 Flash Natural TTS, falling back to the
 * highest-ranked Natural/Neural browser voice with sentence-level punctuation pauses.
 */
export async function speak({ ctx, apiKey, text, lang = 'tr-TR' }) {
  if (!text) return
  const settings = voiceSettings()
  try {
    if (!apiKey || !ctx) throw new Error('No audio context')
    const audio = await synthesize(apiKey, text, settings.ttsVoice)
    await playAudio(ctx, audio, settings.speechRate)
  } catch {
    await speakWithBrowser(text, lang, settings.speechRate)
  }
}

/** Two soft rising notes: "I'm listening". */
export function chime(ctx) {
  if (!ctx || ctx.state !== 'running') return Promise.resolve()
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
