import { useState } from 'react'
import {
  createAdminAuthAccount,
  getFriendlyFirebaseError,
  signInAdmin,
} from '../services/firebasePlatformService'

export default function AdminLogin({
  pendingUser,
  authError,
  onRecheckAdmin,
  onSignOut,
}) {
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [copiedUid, setCopiedUid] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (!email.trim() || !password) {
      setError('Enter both email and password.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      if (mode === 'signin') {
        await signInAdmin(email.trim(), password)
      } else {
        await createAdminAuthAccount(email.trim(), password)
      }
    } catch (err) {
      setError(getFriendlyFirebaseError(err))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCopyUid() {
    if (!pendingUser?.uid) return
    try {
      await navigator.clipboard.writeText(pendingUser.uid)
      setCopiedUid(true)
      setTimeout(() => setCopiedUid(false), 2000)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  if (pendingUser) {
    const isPermissionError = authError?.code === 'permission-denied'

    return (
      <div className="login-shell">
        <div className="login-card" style={{ maxWidth: 520 }}>
          <div className="brand-mark">
            <div className="brand-icon">CF</div>
            <div>
              <div className="brand-name">CourseFlow Admin</div>
              <div className="brand-sub">Firebase Project: course-de728</div>
            </div>
          </div>

          <h1>{isPermissionError ? 'Publish Firestore Rules First' : 'Admin Approval Pending'}</h1>
          <p className="login-subtitle">
            Signed in as <strong>{pendingUser.email}</strong>.{' '}
            {isPermissionError
              ? 'Firestore is still blocking reads/writes until firestore.rules is published in Firebase Console.'
              : 'Your admin account was created with isAdmin: false by default. Change it to true in Firebase Console to unlock the dashboard.'}
          </p>

          <div className="demo-hint" style={{ marginTop: 0, marginBottom: 16 }}>
            <div style={{ marginBottom: 8 }}>
              <strong>Your Firebase Auth UID:</strong>{' '}
              <code>{pendingUser.uid}</code>{' '}
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginLeft: 6 }}
                onClick={handleCopyUid}
              >
                {copiedUid ? 'Copied' : 'Copy UID'}
              </button>
            </div>
            {isPermissionError ? (
              <ol style={{ margin: '8px 0 0 18px', padding: 0, lineHeight: 1.65 }}>
                <li>
                  Open Firebase Console &rarr; <strong>Firestore Database</strong> &rarr;{' '}
                  <strong>Rules</strong> tab.
                </li>
                <li>
                  Paste the updated <code>firestore.rules</code> from this project and click{' '}
                  <strong>Publish</strong>.
                </li>
                <li>
                  Click <strong>Re-check Admin Access</strong> below — this will auto-create{' '}
                  <code>admins/{pendingUser.uid}</code> with <code>isAdmin: false</code>.
                </li>
              </ol>
            ) : (
              <ol style={{ margin: '8px 0 0 18px', padding: 0, lineHeight: 1.65 }}>
                <li>
                  Current Firestore status: <code>admins/{pendingUser.uid}</code> has{' '}
                  <code>isAdmin = false</code>.
                </li>
                <li>
                  Open Firebase Console &rarr; <strong>Firestore Database</strong> &rarr;{' '}
                  <strong>Data</strong> &rarr; <code>admins</code> &rarr;{' '}
                  <code>{pendingUser.uid}</code>.
                </li>
                <li>
                  Change <code>isAdmin</code> from <code>false</code> to <code>true</code> and click{' '}
                  <strong>Update</strong>. The dashboard will unlock automatically.
                </li>
              </ol>
            )}
          </div>

          {authError && (
            <div className="error-banner" style={{ marginBottom: 16 }}>
              <div>{getFriendlyFirebaseError(authError)}</div>
              <div style={{ marginTop: 6, fontSize: 11.5, opacity: 0.85 }}>
                <code>
                  {authError.code || 'error'}: {authError.message}
                </code>
              </div>
            </div>
          )}

          <div className="course-actions">
            <button type="button" className="btn btn-primary" onClick={onRecheckAdmin}>
              Re-check Admin Access
            </button>
            <button type="button" className="btn" onClick={onSignOut}>
              Sign Out
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="brand-mark">
          <div className="brand-icon">CF</div>
          <div>
            <div className="brand-name">CourseFlow Admin</div>
            <div className="brand-sub">Firebase: course-de728</div>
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
            Admin Sign In
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'signup' ? 'active' : ''}`}
            onClick={() => {
              setMode('signup')
              setError('')
            }}
          >
            Create Auth Account
          </button>
        </div>

        <h1>{mode === 'signin' ? 'Sign In' : 'Create Admin Account'}</h1>
        <p className="login-subtitle">
          {mode === 'signin'
            ? 'Sign in with your Firebase Authentication admin credentials.'
            : 'New admin accounts start with isAdmin: false by default until you set isAdmin to true in Firebase Console.'}
        </p>

        <form className="form-stack" onSubmit={handleSubmit}>
          {error && <div className="error-banner">{error}</div>}

          <div className="field">
            <label htmlFor="admin-email">Email</label>
            <input
              id="admin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              disabled={submitting}
              autoComplete="email"
            />
          </div>

          <div className="field">
            <label htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Enter password'}
              disabled={submitting}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting
              ? 'Connecting to Firebase...'
              : mode === 'signin'
                ? 'Sign In to Admin Panel'
                : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  )
}
