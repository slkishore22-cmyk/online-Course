import { STUDENT_STATUS } from '../services/studentService'
import { formatDate } from '../utils/formatters'

export default function ApprovalPending({ user, profile, authError, onSignOut }) {
  const status = profile?.status || STUDENT_STATUS.PENDING
  const isRevoked = status === STUDENT_STATUS.REVOKED

  return (
    <div className="portal-center">
      <div className="gate-card">
        <div className="brand-row" style={{ justifyContent: 'center' }}>
          <div className="brand-badge">LH</div>
          <div style={{ textAlign: 'left' }}>
            <div className="brand-title">LearnHub</div>
            <div className="brand-tag">Student Access Status</div>
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <span className={`badge ${isRevoked ? 'badge-revoked' : 'badge-pending'}`}>
            {isRevoked ? 'Access Revoked' : 'Pending One-Time Approval'}
          </span>
        </div>

        <h1>{isRevoked ? 'Course Access Unavailable' : 'Waiting for Admin Approval'}</h1>
        <p className="muted-sub">
          {isRevoked
            ? 'Your access to recorded courses has been revoked by the administrator.'
            : 'Thank you for registering! Once the administrator approves your account, all Long-Form and Short-Form courses will unlock automatically.'}
        </p>

        {authError && (
          <div className="error-banner" style={{ marginBottom: 14 }}>
            {authError}
          </div>
        )}

        <div className="info-box" style={{ marginBottom: 18 }}>
          <div>
            <strong>Student:</strong> {profile?.name || user.displayName || 'Student'}
          </div>
          <div>
            <strong>Email:</strong> {profile?.email || user.email}
          </div>
          <div>
            <strong>Requested On:</strong> {formatDate(profile?.requestedAt)}
          </div>
        </div>

        <button type="button" className="btn" onClick={onSignOut}>
          Sign Out
        </button>
      </div>
    </div>
  )
}
