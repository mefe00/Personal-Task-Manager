import { Routes, Route, Navigate } from 'react-router-dom'
import ProtectedRoute from './components/auth/ProtectedRoute'
import MainLayout from './layouts/MainLayout'
import Login from './pages/Login'
import Register from './pages/Register'
import Dashboard from './pages/Dashboard'
import Projects from './pages/Projects'
import ProjectDetails from './pages/ProjectDetails'
import TaskView from './pages/TaskView'
import MediaTracker from './pages/MediaTracker'
import Settings from './pages/Settings'
import Notes from './pages/Notes'
import Profile from './pages/Profile'
import Assistant from './pages/Assistant'
import ForgotPassword from './pages/ForgotPassword'
import UpdatePassword from './pages/UpdatePassword'
import MiniWidget from './pages/MiniWidget'
import Clip from './pages/Clip'
import Tools from './pages/Tools'
import Reminders from './pages/Reminders'

/**
 * Main App component - Defines all application routes.
 *
 * Public routes:
 *  - /login            -> Login page
 *  - /register         -> Register page
 *  - /forgot-password  -> Request a password-reset email
 *  - /update-password  -> Set a new password (reset link or signed in)
 *
 * Protected, without the app shell:
 *  - /mini-widget -> Pop-out Mini-Widget (stopwatch, quick note, toasts)
 *  - /clip        -> Web clipper window (extension and bookmarklet)
 *
 * Protected routes (wrapped in ProtectedRoute + MainLayout):
 *  - /                    -> Dashboard
 *  - /projects            -> Projects CRUD
 *  - /projects/:projectId -> Project Details (project-specific tasks)
 *  - /tasks               -> TaskView (infinite nested tasks)
 *  - /media               -> MediaTracker (books, movies, other)
 *  - /notes               -> Research notebook
 *  - /assistant           -> AI assistant (bring your own key)
 *  - /tools               -> Converters (images, PDF to Markdown, CSV/JSON)
 *  - /settings            -> Settings
 */
function App() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/update-password" element={<UpdatePassword />} />

      {/* Pop-out Mini-Widget: protected, but without the app shell */}
      <Route
        path="/mini-widget"
        element={
          <ProtectedRoute>
            <MiniWidget />
          </ProtectedRoute>
        }
      />

      {/* Web clipper window: protected, but without the app shell */}
      <Route
        path="/clip"
        element={
          <ProtectedRoute>
            <Clip />
          </ProtectedRoute>
        }
      />

      {/* Protected routes with MainLayout */}
      <Route
        element={
          <ProtectedRoute>
            <MainLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:projectId" element={<ProjectDetails />} />
        <Route path="/tasks" element={<TaskView />} />
        <Route path="/reminders" element={<Reminders />} />
        <Route path="/media" element={<MediaTracker />} />
        <Route path="/notes" element={<Notes />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/settings" element={<Settings />} />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App