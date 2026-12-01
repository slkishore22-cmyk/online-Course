import { useState } from 'react'
import {
  getFriendlyError,
  registerStudent,
  signInStudent,
} from '../services/studentService'

export default function StudentAuth({ sessionNotice = '' }) {
  const [mode, setMode] = useState('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    if (mode === 'signup' && !name.trim()) {
      setError('Please enter your full name.')
      return
    }
    if (!email.trim() || !password) {
      setError('Please enter both email and password.')
      return
    }

    setError('')
    setSubmitting(true)
    try {
      if (mode === 'signin') {
        await signInStudent(email.trim(), password)
      } else {
        await registerStudent({
          name: name.trim(),
          email: email.trim(),
          password,
        })
      }
    } catch (err) {
      setError(getFriendlyError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="portal-center">
      <div className="auth-card">
        <div className="brand-row">
          <div className="brand-badge">LH</div>
          <div>
            <div className="brand-title">LearnHub</div>
            <div className="brand-tag">Student Learning Portal</div>
          </div>
        </div>

        <div className="tab-group" style={{ marginBottom: 18 }}>
          <button
            type="button"
            className={`tab-btn ${mode === 'signin' ? 'active' : ''}`}
            onClick={() => {
              setMode('signin')
              setError('')
            }}
          >
            Student Sign In
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'signup' ? 'active' : ''}`}
            onClick={() => {
              setMode('signup')
              setError('')
            }}
          >
            New Student Signup
          </button>
        </div>

        <h1>{mode === 'signin' ? 'Welcome Back' : 'Create Student Account'}</h1>
        <p className="muted-sub">
          {mode === 'signin'
            ? 'Sign in to continue watching your Long-Form and Short-Form video courses.'
            : 'First-time students require a one-time admin approval before unlocking course videos.'}
        </p>

        <form className="form-stack" onSubmit={handleSubmit}>
          {sessionNotice && <div className="error-banner">{sessionNotice}</div>}
          {error && <div className="error-banner">{error}</div>}

          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="student-name">Full Name</label>
              <input
                id="student-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Mehta"
                disabled={submitting}
                autoComplete="name"
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="student-email">Email Address</label>
            <input
              id="student-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              disabled={submitting}
              autoComplete="email"
            />
          </div>

          <div className="field">
            <label htmlFor="student-password">Password</label>
            <input
              id="student-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
              disabled={submitting}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            />
          </div>

          <button type="submit" className="btn btn-brand" disabled={submitting}>
            {submitting
              ? 'Please wait...'
              : mode === 'signin'
                ? 'Sign In'
                : 'Register & Request Access'}
          </button>
        </form>
      </div>
    </div>
  )
}
