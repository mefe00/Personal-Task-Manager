import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { useAuth } from '../contexts/AuthContext'
import AuthShell, { AuthField, AuthSubmit } from '../components/auth/AuthShell'

/**
 * UpdatePassword page - Sets a new password.
 * Reached from the reset email (Supabase signs the user in from the link) or
 * from Settings while signed in. Without a session the link has expired.
 */
export default function UpdatePassword() {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const { user, loading, updatePassword } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters')
      return
    }

    setSaving(true)
    const { error } = await updatePassword(password)
    setSaving(false)

    if (error) {
      setError(error.message)
      return
    }
    toast.success('Password updated')
    navigate('/')
  }

  if (loading) {
    return (
      <AuthShell title="Reset your password" subtitle="Checking your reset link…">
        <div className="flex justify-center py-6">
          <span className="w-8 h-8 rounded-full border-[3px] border-blue-500/20 border-t-blue-500 animate-spin" />
        </div>
      </AuthShell>
    )
  }

  if (!user) {
    return (
      <AuthShell
        title="Link expired"
        subtitle="This password reset link is invalid or has already been used. Request a new one to continue."
        footer={
          <Link to="/login" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
            Back to sign in
          </Link>
        }
      >
        <Link
          to="/forgot-password"
          className="w-full flex items-center justify-center h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-neon"
        >
          Request a new link
        </Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle={`For ${user.email}. You stay signed in on this device.`}
      error={error}
      footer={
        <Link to="/" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
          Cancel
        </Link>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthField
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 6 characters."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <AuthField
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />
        <div className="pt-2">
          <AuthSubmit loading={saving}>Update password</AuthSubmit>
        </div>
      </form>
    </AuthShell>
  )
}
