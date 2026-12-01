import { useEffect, useState } from 'react'
import {
  getFriendlyFirebaseError,
  STUDENT_STATUS,
} from '../services/firebasePlatformService'
import { formatDate } from '../utils/formatters'

export default function StudentsView({
  students,
  sessionsById = {},
  onUpdateStudentStatus,
  onForceSignOutStudent,
  onCreateTestStudent,
}) {
  const [statusFilter, setStatusFilter] = useState(STUDENT_STATUS.PENDING)
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [actionError, setActionError] = useState('')

  const [simName, setSimName] = useState('')
  const [simEmail, setSimEmail] = useState('')
  const [showSimModal, setShowSimModal] = useState(false)
  const [simSaving, setSimSaving] = useState(false)
  const [simError, setSimError] = useState('')

  useEffect(() => {
    if (!showSimModal) return
    function onKeyDown(e) {
      if (e.key === 'Escape' && !simSaving) setShowSimModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showSimModal, simSaving])

  const counts = {
    all: students.length,
    pending: students.filter((s) => s.status === STUDENT_STATUS.PENDING).length,
    approved: students.filter((s) => s.status === STUDENT_STATUS.APPROVED).length,
    revoked: students.filter((s) => s.status === STUDENT_STATUS.REVOKED).length,
  }

  const filtered = students.filter((student) => {
    const matchesStatus = statusFilter === 'all' || student.status === statusFilter
    const q = search.trim().toLowerCase()
    const matchesSearch =
      !q ||
      (student.name || '').toLowerCase().includes(q) ||
      (student.email || '').toLowerCase().includes(q)
    return matchesStatus && matchesSearch
  })

  async function handleStatusChange(studentId, nextStatus) {
    setBusyId(studentId)
    setActionError('')
    try {
      await onUpdateStudentStatus(studentId, nextStatus)
    } catch (err) {
      setActionError(getFriendlyFirebaseError(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleForceSignOut(student) {
    const confirmed = window.confirm(
      `Reset device lock for "${student.name}"? This unlocks their account so they can sign in on one new device.`,
    )
    if (!confirmed) return
    setBusyId(student.id)
    setActionError('')
    try {
      await onForceSignOutStudent?.(student.id)
    } catch (err) {
      setActionError(getFriendlyFirebaseError(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleSimSubmit(e) {
    e.preventDefault()
    if (!simName.trim() || !simEmail.trim()) {
      setSimError('Enter both student name and email.')
      return
    }
    setSimSaving(true)
    setSimError('')
    try {
      await onCreateTestStudent({
        name: simName.trim(),
        email: simEmail.trim(),
      })
      setSimName('')
      setSimEmail('')
      setShowSimModal(false)
      setStatusFilter(STUDENT_STATUS.PENDING)
    } catch (err) {
      setSimError(getFriendlyFirebaseError(err))
    } finally {
      setSimSaving(false)
    }
  }

  return (
    <>
      {actionError && <div className="error-banner">{actionError}</div>}

      <div className="panel-card">
        <div className="panel-header">
          <div>
            <h2>One-Time Student Validation</h2>
            <p className="stat-note">
              First-time students arriving from the separate Student App appear as Pending in Firestore. One
              approval unlocks all Long-Form &amp; Short-Form courses permanently. Zero payment logic.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setShowSimModal(true)}>
            + Add Test Student
          </button>
        </div>

        <div className="toolbar" style={{ marginBottom: 16 }}>
          <div className="tab-group">
            <button
              type="button"
              className={`tab-btn ${statusFilter === STUDENT_STATUS.PENDING ? 'active' : ''}`}
              onClick={() => setStatusFilter(STUDENT_STATUS.PENDING)}
            >
              Pending ({counts.pending})
            </button>
            <button
              type="button"
              className={`tab-btn ${statusFilter === STUDENT_STATUS.APPROVED ? 'active' : ''}`}
              onClick={() => setStatusFilter(STUDENT_STATUS.APPROVED)}
            >
              Approved ({counts.approved})
            </button>
            <button
              type="button"
              className={`tab-btn ${statusFilter === STUDENT_STATUS.REVOKED ? 'active' : ''}`}
              onClick={() => setStatusFilter(STUDENT_STATUS.REVOKED)}
            >
              Revoked ({counts.revoked})
            </button>
            <button
              type="button"
              className={`tab-btn ${statusFilter === 'all' ? 'active' : ''}`}
              onClick={() => setStatusFilter('all')}
            >
              All ({counts.all})
            </button>
          </div>

          <input
            type="search"
            className="search-input"
            placeholder="Search by student name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">No students in this list yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Registered Device</th>
                  <th>First Login</th>
                  <th>Validated On</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((student) => {
                  const session = sessionsById[student.id]
                  return (
                    <tr key={student.id}>
                      <td>
                        <strong>{student.name}</strong>
                        <div className="stat-note">{student.email}</div>
                      </td>
                      <td>
                        <span className={`badge badge-${student.status}`}>
                          {student.status === STUDENT_STATUS.PENDING && 'Pending'}
                          {student.status === STUDENT_STATUS.APPROVED && 'Approved'}
                          {student.status === STUDENT_STATUS.REVOKED && 'Revoked'}
                        </span>
                      </td>
                      <td>
                        {session ? (
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                              {session.deviceLabel || 'Locked Device'}
                            </div>
                            <div className="stat-note">
                              ID: {String(session.deviceId || '').slice(0, 8)} ·{' '}
                              {formatDate(session.updatedAt)}
                            </div>
                          </div>
                        ) : (
                          <span className="stat-note">Not bound yet</span>
                        )}
                      </td>
                      <td>{formatDate(student.requestedAt)}</td>
                      <td>{formatDate(student.approvedAt)}</td>
                      <td>
                        <div className="course-actions">
                          {student.status !== STUDENT_STATUS.APPROVED && (
                            <button
                              type="button"
                              className="btn btn-success btn-sm"
                              disabled={busyId === student.id}
                              onClick={() =>
                                handleStatusChange(student.id, STUDENT_STATUS.APPROVED)
                              }
                            >
                              Approve (One-Time)
                            </button>
                          )}
                          {session && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyId === student.id}
                              onClick={() => handleForceSignOut(student)}
                            >
                              Reset Device Lock
                            </button>
                          )}
                          {student.status !== STUDENT_STATUS.REVOKED && (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              disabled={busyId === student.id}
                              onClick={() =>
                                handleStatusChange(student.id, STUDENT_STATUS.REVOKED)
                              }
                            >
                              {student.status === STUDENT_STATUS.PENDING ? 'Reject' : 'Revoke'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showSimModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !simSaving) setShowSimModal(false)
          }}
        >
          <div className="modal-card">
            <div className="panel-header">
              <h2>Create Test Student Request</h2>
              <button
                type="button"
                className="btn btn-sm"
                disabled={simSaving}
                onClick={() => setShowSimModal(false)}
              >
                Close
              </button>
            </div>

            <form className="form-stack" onSubmit={handleSimSubmit}>
              {simError && <div className="error-banner">{simError}</div>}

              <div className="field">
                <label htmlFor="sim-name">Student Full Name</label>
                <input
                  id="sim-name"
                  type="text"
                  value={simName}
                  onChange={(e) => setSimName(e.target.value)}
                  placeholder="e.g. Ananya Sharma"
                  disabled={simSaving}
                />
              </div>

              <div className="field">
                <label htmlFor="sim-email">Student Email</label>
                <input
                  id="sim-email"
                  type="email"
                  value={simEmail}
                  onChange={(e) => setSimEmail(e.target.value)}
                  placeholder="ananya@example.com"
                  disabled={simSaving}
                />
              </div>

              <div className="course-actions" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={simSaving}
                  onClick={() => setShowSimModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={simSaving}>
                  {simSaving ? 'Saving to Firestore...' : 'Create Pending Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
