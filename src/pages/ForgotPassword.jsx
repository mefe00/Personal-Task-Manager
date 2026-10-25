import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import AuthShell, { AuthField, AuthSubmit } from '../components/auth/AuthShell'

/**
 * ForgotPassword page - Requests a Supabase password-reset email.
 * The emailed link opens /update-password with a recovery session.
 */
export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const { resetPassword } = useAuth()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    const { error } = await resetPassword(email)

    setLoading(false)
    if (error) {
      setError(error.message)
      return
    }
    setSent(true)
  }

  const backToSignIn = (
    <Link to="/login" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
      Back to sign in
    </Link>
  )

  if (sent) {
    return (
      <AuthShell
        title="Check your email"
        subtitle={`If an account exists for ${email}, a link to reset your password is on its way. It expires after one hour.`}
        footer={backToSignIn}
      >
        <button
          type="button"
          onClick={() => setSent(false)}
          className="w-full h-11 rounded-xl border border-line bg-field font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/5"
        >
          Use a different email
        </button>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email you signed up with and we will send you a reset link."
      error={error}
      footer={backToSignIn}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthField
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          required
        />
        <div className="pt-2">
          <AuthSubmit loading={loading}>Send reset link</AuthSubmit>
        </div>
      </form>
    </AuthShell>
  )
}
