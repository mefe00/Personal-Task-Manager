# Planning - Personal Task Manager

A modern, professional Personal Task Manager, Project Management application and research workspace. It combines an infinite nested task engine, Kanban boards, rich-text task descriptions, time tracking, a tagged research notebook with a web clipper, in-browser converter tools, a media tracker, and live dashboard feeds in an Apple-style interface (system grays, system blue, SF Pro or Inter type, Liquid Glass navigation) with dark and light modes.

## Overview

Planning is built for professionals who need a single, focused workspace to manage projects, tasks, reading lists, and daily time across one account. The application runs entirely on Supabase for authentication, storage, and a relational PostgreSQL backend, while the frontend is a fast React + Vite single-page application.

## Features

### Navigation and Layout
- Floating navigation island centered at the top on every screen size. Collapsed, it is a Liquid Glass pill with the current section and, while the stopwatch holds time, a live timer with rolling digits. Tapping it springs open into a Control Center style panel with the sections, Mini mode, profile, theme switch and sign out; Escape, the scrim, scrolling or picking a destination closes it. While scrolling down the pill tucks its label away.
- Apple-style design system: system gray canvas with a soft color wash, white (dark: #1c1c1e) cards, system blue accent, and SF Pro on Apple devices with Inter elsewhere. Tokens live in `tailwind.config.js` and `src/index.css`.
- Motion throughout: pages blur-and-rise on navigation, dashboard sections arrive in sequence with counting numbers, segmented controls slide their selection, modals spring in, and buttons press down on tap.
- Dashboard hero draws today as a 24-hour scale with the current time and every scheduled task on it.
- Hover-revealed task actions stay visible on touch screens; reduced-motion preferences are respected.

### Task Engine
- Infinite nested tasks using the Adjacency List pattern (`parent_id` referencing `tasks.id`) with recursive rendering.
- Cascade completion with the option to complete an entire sub-tree.
- Inbox, Daily, Weekly, and Monthly views with smart date filtering.
- Inbox view hides completed tasks and project tasks, and sorts the newest entries first.
- Contextual task editor: Tags and Kanban board status fields are hidden for standalone (non-project) tasks.
- Quick read-only description viewer to inspect a task's rich-text description without entering edit mode.
- Drag-and-drop Kanban board (Todo / In Progress / Done) per project, with priority flags and tag badges.
- Task dependencies with "Blocked by" chips, a red Overdue badge on past-due tasks, and an admin notification.

### Profile and Settings
- Dedicated Profile page (`/profile`) for the public identity: bio, social links, and completed projects, reached from the avatar menu.
- Settings holds private system configuration only: account details, profile photo, appearance, the Theme Studio, the AI assistant key, custom news sources and email notifications.

### Dynamic Themes
- Theme Studio in Settings offers five background presets: Classic Slate, Sunrise, Clear Daylight, Dusk, and Midnight Blue.
- Optional time-of-day matching rotates the background automatically for the current hour, re-evaluated once a minute.
- Optional custom background image layered over the gradient; only http(s) URLs are accepted, and the value is validated before use.
- Preferences persist per user in the `user_preferences` table; the resolved background is published as CSS variables so every surface stays consistent.

### Collaboration
- Team tab per project with a secure, RPC-backed user search (match by email or full name) and Admin/Member roles.
- Task assignment by dragging a member avatar from the palette onto a task, or via the assign popover; assignee avatars render below tasks in both List and Board views.
- Overdue monitoring: past-due tasks show a red badge, the project header shows an overdue counter, and the project admin receives an in-app notification.
- Quick Notes scratchpad with instant localStorage persistence, "Send to Project" delivery into the `project_notes` table, and a global Notes page for every captured note.

### Rich-Text Descriptions
- Notion-style rich-text editor powered by Tiptap for task descriptions.
- Supports headings, bullet and ordered lists, code blocks, bold, and italic.

### Time Tracking
- Integrated time tracker card on the Dashboard; the timer keeps running across pages, reloads and the pop-out Mini-Widget.
- Live timer with play, pause, and stop-to-save controls; entries persist to the `time_logs` table.
- Monthly hours-worked bar chart on the Dashboard.

### AI Assistant (Bring Your Own Key)
- Chat page (`/assistant`) that answers questions about your own data, such as "How many tasks do I have today?" or "What is overdue?".
- Paste an Anthropic (`sk-ant-...`), OpenAI (`sk-...`) or Google AI Studio (any other format, such as `AIza...` or `AQ....`) API key in Settings; the provider is detected from the key and the model can be chosen (defaults: `claude-opus-5-5`, `gpt-5-mini`, `gemini-flash-lite-latest`). A saved model that belongs to another provider is ignored. When a Gemini model is overloaded (503/429, or no answer within 20 seconds), the next Gemini model is tried automatically.
- Every question carries a fresh snapshot of your tasks, projects and the last 30 days of time logs in the system prompt. Requests go straight from the browser to the provider; Anthropic replies stream in through the official SDK (loaded only when the assistant is used) and Gemini replies stream over server-sent events.

### Voice Commands
- The microphone button (above Quick Notes) takes a spoken update such as "I finished the POWER layer schematic in Actuator; tomorrow I'll do the MCU layer". The open task that means the same thing is ticked off (or added as done when there is none), and the next step is created with its due date in that project.
- Runs on the free Gemini API with the Google AI Studio key from Settings: the recording (converted to 16 kHz WAV in the browser) goes to Gemini together with your projects and open tasks, and comes back as a validated plan. Projects are matched by name only; when a named project does not exist the tasks are added without one, and the reply says so.
- The app talks back: a quick "on it" while it works, then a sentence saying what it did, with Gemini's natural text-to-speech (falling back to the browser's voice). A result card lists every change with one-tap Undo, and every task list refreshes on its own.
- Recording stops by itself when you go quiet, so no tap is needed to finish a sentence. Questions ("What is due tomorrow?") are answered from your open tasks.
- Conversation mode (Settings -> Voice commands): after each answer the app listens again, so follow-up questions and commands need no tap. Earlier turns are sent along, so "that task" or "the same project" resolve correctly. Staying quiet for eight seconds, saying "that's all", or tapping End finishes the conversation; its card keeps every change with a single Undo.
- Wake word (Settings -> Voice commands): say "Hey Planning" to start a command hands-free while the app is open. Detection runs offline in the browser (Vosk speech recognition compiled to WebAssembly, limited to a two-entry grammar), so no audio leaves the device until the phrase is heard. The small English model (about 40 MB) downloads on first use and is kept in IndexedDB; a dot on the microphone button is amber while it starts and green while it listens. Both options are stored per device.

### Research Notebook
- Notes is a tagged research notebook (`project_notes`): quick notes, web clips (selected text, code with its line breaks, links, images, whole pages) and AI-written notes and reports, each optionally attached to a project.
- Search across titles, text, links and tags; filter by project, type and any combination of tags (with counts); edit, copy and delete in place. Code clips render as code blocks, images as previews, links with their site.
- "Organize with AI" merges the notes currently in view into one structured note; "Write report" turns them into a Markdown research report (summary, sections, comparison tables, open questions, sources). Results stream in and can be copied, downloaded as `.md`, or saved back with the same project and tags. Both run on the assistant key from Settings.
- A quick launch strip opens ChatGPT, Gemini, Claude, DeepSeek and Perplexity in new tabs. These sites refuse to be embedded in other pages, so research happens there and the web clipper brings the results back.

### Web Clipper
- Browser extension (`extension/`, Manifest V3 for Chrome, Edge, Brave and Firefox): "Send to Planning" in the right-click menu for selections, links, images and pages, a toolbar button and Alt+Shift+S. A small Planning window opens with the clip ready; pick the project and tags (the last choice is remembered) and it lands in Notes, which refreshes on its own.
- Bookmarklet (Settings -> Web clipper) for any browser without installing anything.
- The clip travels in the URL hash to `/clip`, so the extension holds no credentials; the window uses the Planning session of that browser, and signing in from it returns to the clip.

### Tools
- Image converter: any mix of PNG, JPEG and WebP (also GIF and BMP input) to one format in bulk, with quality and maximum size; download each file or everything as one ZIP.
- PDF to Markdown: local conversion with pdf.js (headings from font sizes, lists, paragraphs, joined hyphenation) or AI conversion with Gemini for tables, multi-column layouts and scanned pages.
- CSV and JSON in both directions (comma, semicolon or tab separators, quoted fields).
- Everything runs in the browser, so files are not uploaded to conversion websites; text results can be saved to Notes. The Assistant uses the same converter for PDF attachments, reads the latest notes, and saves any reply to Notes.

### Mini-Widget and Notifications
- "Mini mode" in the navigation island pops out a 350 x 500 window (`/mini-widget`) with only the stopwatch, the quick-note pad and incoming notifications. Timer and note draft stay in sync with the main window.
- Email webhooks: an automation (Zapier, Make, n8n or a mail forwarder) inserts rows into `email_notifications`, and Supabase Realtime shows each one as an iOS-style banner in the app and in the Mini-Widget. Settings shows the endpoint and your user ID and can send a test notification.

### Dashboard Feeds
- Weather for the user's location from the free Open-Meteo API (browser Geolocation): temperature, feels-like, humidity, wind, and a 3-day forecast with iOS-style temperature range bars.
- The news feed sits under Today's agenda as a compact card with the freshest stories; tapping it carries the card to the center of the screen, where it opens into the full, scrollable feed.
- An Instagram-style news feed with photos, aggregated from keyless, CORS-friendly public endpoints: Hacker News (Algolia), DEV, Spaceflight News and Wikipedia's "In the news", plus any RSS or Atom feeds added in Settings (read directly when the site allows it, otherwise through the free rss2json.com API). Text-only stories render as typographic cards.
- Story bubbles along the top filter by category (Quantum, AI, Space, Turkey, World, Science, Economy, Technology, Programming, or General), detected from each headline and summary.
- Like (or double-tap the media), open the discussion, share, and save posts; likes and saved posts stay in the browser and saved posts get their own story. More posts load as you scroll, with skeleton placeholders and an "all caught up" end state.

### Media Tracker
- A dedicated page to track Books to read, Movies to watch, and other media.
- Add, filter, mark-as-completed, and remove entries persisted to the `media_tracker` table.

### Authentication and Security
- Email/password authentication via Supabase Auth, with "Forgot password" (reset email) and "Update password" flows; signed-in users can change their password from Settings.
- Row Level Security (RLS) on all tables; users only access their own data.
- Protected routes with loading states and automatic profile creation on signup.

## Architecture

The application uses a single Supabase project for the entire backend:

- Authentication and user profiles (`profiles`).
- Projects and nested tasks with RLS-safe ownership (`user_id`).
- Time logging (`time_logs`).
- Media tracking (`media_tracker`).
- Private preferences, including the AI key and news sources (`user_preferences`).
- Email-webhook notifications delivered through Realtime (`email_notifications`).
- Storage buckets for user avatars and project cover images.

The frontend fetches data through small, focused custom hooks (`useProjects`, `useTasks`, `useTimeLogs`, `useMediaTracker`) and keeps local state synchronized with Supabase after every mutation.

## Tech Stack

| Layer            | Technology                                       |
|------------------|--------------------------------------------------|
| Frontend         | React 18, Vite                                    |
| Styling          | Tailwind CSS 3 (token-based Apple-style theme)    |
| Animations       | Framer Motion                                     |
| Icons            | Lucide React                                      |
| Routing          | React Router DOM v6                               |
| Charts           | Recharts                                          |
| Drag & Drop      | @hello-pangea/dnd                                 |
| Rich Text        | Tiptap (@tiptap/react + StarterKit)               |
| AI               | Anthropic SDK (@anthropic-ai/sdk), OpenAI and Gemini REST |
| Wake word        | vosk-browser (offline Kaldi speech recognition in WebAssembly) |
| Documents        | pdf.js (pdfjs-dist) for PDF text extraction       |
| Backend          | Supabase (PostgreSQL, Auth, Storage, Realtime, RLS) |
| Deployment       | Netlify (Frontend) and Supabase (Backend)         |

## Project Structure

```
/database         # Supabase SQL: supabase_setup_all.sql, cron_notifications_setup.sql
  /migrations     # individual idempotent scripts, one per phase
/docs             # phase specs and AI reports (local notes, not code)
/extension        # Send to Planning browser extension (Manifest V3)
/public           # static files served as-is (favicon)
/release          # packed extension (.crx) and its signing key (local only)
/scripts          # check-converters.mjs, run-supabase-sql.sh, start-web-planlama.sh
/src
  /components
    /auth          # ProtectedRoute, AuthShell (sign-in / register layout)
    /dashboard     # DayRuler, Weather card and the Instagram-style news feed
    /notes         # NoteCard, NoteForm, NoteEditor, TagInput, AiDigest (research notebook)
    /projects      # TeamTab, TeamPalette (collaboration)
    /settings      # AssistantCard, VoiceCard, ClipperCard, NewsSourcesCard, NotificationsCard
    /tasks         # TaskItem, TaskEditorModal, KanbanBoard, AssigneeAvatars
    /tools         # ImageConverter, PdfToMarkdown, CsvJson
    /ui            # AppNav (navigation island), ActivePill, BrandMark, Modal, QuickNotes, RichTextEditor, RollingDigits, Stopwatch, VoiceCommand
  /contexts        # Auth, Theme, Preferences, Stopwatch providers
  /hooks           # Data hooks (projects, tasks, time logs, media, notes, team, email notifications)
  /layouts         # MainLayout (navigation island shell)
  /lib             # supabase client, utilities, AI assistant, RSS reader, voice commands, wake word, notes, converters
  /pages           # Dashboard, Projects, ProjectDetails, TaskView, MediaTracker, Notes, Assistant, Tools, Profile,
                   # Settings, MiniWidget, Clip, Login, Register, ForgotPassword, UpdatePassword
```

## Getting Started

### Prerequisites
- Node.js (18 or later)
- A Supabase project

### Database Setup
The full backend schema is applied with one idempotent script. Open the Supabase SQL Editor and run either:

- `database/supabase_setup_all.sql` - the complete setup in a single file (recommended), or
- the individual scripts below from `database/migrations/`, in order.

1. `supabase_schema.sql` - base schema (profiles, projects, tasks) with RLS policies.
2. `phase6_sql_updates.sql` - storage buckets, cover images, and the `time_logs` table.
3. `phase7_sql_updates.sql` - Kanban status, priority, and tags columns on tasks.
4. `phase8_sql_updates.sql` - the `media_tracker` table with RLS policies.
5. `task2_sql_updates.sql` - the `project_notes` table used by the Quick Notes scratchpad.
6. `phase9_sql_updates.sql` - collaboration tables (`project_members`, `task_assignments`, `task_dependencies`) and `user_preferences`.
7. `phase9_task4_invite_support.sql` - `profiles.email`, the authenticated profile directory policy, and the secure `search_users` RPC used by the Team tab search bar.
8. `phase9_task6_8_sql_updates.sql` - `user_preferences.ai_model` for the assistant, and the `email_notifications` table (RLS + Realtime publication) for the email-webhook banners.
9. `phase10_sql_updates.sql` - research notebook columns on `project_notes` (`kind`, `title`, `source_url`, `tags`), a tags index and size limits.

All of these scripts are idempotent: every policy, trigger, table, column, index, and function is created with a guard (`IF NOT EXISTS`, `DROP ... IF EXISTS`, or `CREATE OR REPLACE`), so they can be re-run at any time and will repair a partially applied database without raising `already exists` errors.

The optional scheduled-email setup is separate: `database/cron_notifications_setup.sql` requires the `pg_cron` and `pg_net` extensions plus a deployed `send-daily-summary` Edge Function, and it needs your project ref and service-role key pasted in before running.

### Applying SQL from the Terminal (optional)
Instead of pasting scripts into the SQL Editor, migrations can be applied with the helper script. Add the connection string (Dashboard -> Project Settings -> Database -> Connection string -> URI) to `.env`, which is gitignored:

```env
SUPABASE_DB_URL=postgresql://postgres.YOUR_PROJECT_REF:YOUR_DB_PASSWORD@aws-0-YOUR_REGION.pooler.supabase.com:5432/postgres
```

Then run:

```bash
./scripts/run-supabase-sql.sh database/supabase_setup_all.sql --verify
```

The script applies the file through `psql` inside a throwaway `postgres:16-alpine` container (no local PostgreSQL client required) and never prints the connection string. Because it is not `VITE_`-prefixed, Vite never exposes it to the browser.

#### Finding the connection string in the Supabase Dashboard

1. Open your project, then click the green **Connect** button in the top bar (or go to **Project Settings -> Database**).
2. Choose **Session pooler** - this string works over IPv4. Use **Direct connection** only if your network supports IPv6.
3. Keep the **URI** tab selected and copy the string. It looks like:

   ```
   postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```

4. Replace `[YOUR-PASSWORD]` with your database password. If you do not have it, use **Reset database password** first and copy the generated value (this does not affect the deployed app, which uses the anon key).
5. Paste the completed string after `SUPABASE_DB_URL=` in `.env`.

If the password contains reserved URI characters (`@ : / ? # & %`), percent-encode them (`@` becomes `%40`, `:` becomes `%3A`, `/` becomes `%2F`, `#` becomes `%23`, `?` becomes `%3F`, `&` becomes `%26`, `%` becomes `%25`), or reset the password to letters and numbers only.

### Environment Configuration
Copy `.env.example` to `.env` and fill in your Supabase credentials:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_PORTFOLIO_WEBHOOK_URL=https://your-webhook-url.com/hook
```

Find these values in the Supabase Dashboard under Settings, then API.

### Enable Email Authentication
In the Supabase Dashboard, go to Authentication and Providers, ensure the Email provider is enabled, and optionally disable email confirmation for local testing.

For the password-reset email, add your app's `/update-password` URL (for example `http://localhost:5173/update-password` and your Netlify URL) under Authentication -> URL Configuration -> Redirect URLs.

### Run the Application

```bash
npm install
npm run dev
```

Open http://localhost:5173 and register a new account.

## Deployment (Netlify)

1. Push this repository to GitHub.
2. In Netlify, create a new site from Git and select the repository.
3. Set the build command to `npm run build` and the publish directory to `dist`.
4. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
5. Deploy.

## License

This project is intended for personal use. You are free to fork and customize it for your own needs.
