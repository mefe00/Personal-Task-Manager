import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { MotionConfig } from 'framer-motion'
import './index.css'
import App from './App.jsx'
import { AuthProvider } from './contexts/AuthContext'
import { PreferencesProvider } from './contexts/PreferencesContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { StopwatchProvider } from './contexts/StopwatchContext'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <PreferencesProvider>
          <ThemeProvider>
            <StopwatchProvider>
              <MotionConfig reducedMotion="user">
                <App />
              </MotionConfig>
            </StopwatchProvider>
          </ThemeProvider>
        </PreferencesProvider>
          <Toaster
            position="top-center"
            containerStyle={{ top: 'calc(env(safe-area-inset-top) + 72px)' }}
            toastOptions={{
              style: {
                background: 'rgba(30, 30, 32, 0.88)',
                backdropFilter: 'blur(20px) saturate(180%)',
                WebkitBackdropFilter: 'blur(20px) saturate(180%)',
                color: '#f5f5f7',
                border: '0.5px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '18px',
                fontSize: '14px',
                fontWeight: 500,
              },
              success: {
                iconTheme: { primary: '#30d158', secondary: '#1d1d1f' },
              },
              error: {
                iconTheme: { primary: '#ff453a', secondary: '#fff' },
              },
            }}
          />
        </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)