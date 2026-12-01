import { useState } from 'react'
import { COURSE_FORMATS, STUDENT_STATUS } from '../services/firebasePlatformService'
import { formatDate } from '../utils/formatters'

export default function OverviewView({
  courses,
  students,
  onNavigate,
  onSelectCourse,
  onUpdateStudentStatus,
  onSeedStarterCourses,
}) {
  const [busyStudentId, setBusyStudentId] = useState(null)
  const [seeding, setSeeding] = useState(false)

  const longFormCount = courses.filter((c) => c.format === COURSE_FORMATS.LONG_FORM).length
  const shortFormCount = courses.filter((c) => c.format === COURSE_FORMATS.SHORT_FORM).length
  const totalVideos = courses.reduce((sum, c) => sum + (c.videoCount ?? 0), 0)
  const pendingStudents = students.filter((s) => s.status === STUDENT_STATUS.PENDING)
  const approvedCount = students.filter((s) => s.status === STUDENT_STATUS.APPROVED).length

  async function handleStudentAction(studentId, status) {
    setBusyStudentId(studentId)
    try {
      await onUpdateStudentStatus(studentId, status)
    } finally {
      setBusyStudentId(null)
    }
  }

  async function handleSeed() {
    setSeeding(true)
    try {
      await onSeedStarterCourses()
    } finally {
      setSeeding(false)
    }
  }

  return (
    <>
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Main Courses</div>
          <div className="stat-value">{courses.length}</div>
          <div className="stat-note">
            {longFormCount} Long-Form · {shortFormCount} Short-Form
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Sub-Recorded Videos</div>
          <div className="stat-value">{totalVideos}</div>
          <div className="stat-note">Private Server + Firestore</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Pending Approvals</div>
          <div className="stat-value">{pendingStudents.length}</div>
          <div className="stat-note">First-time students awaiting access</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Approved Students</div>
          <div className="stat-value">{approvedCount}</div>
          <div className="stat-note">One-time validated · No payments</div>
        </div>
      </div>

      <div className="split-grid">
        <div className="panel-card">
          <div className="panel-header">
            <h2>Pending One-Time Approvals</h2>
            <button type="button" className="btn btn-sm" onClick={() => onNavigate('students')}>
              Manage All
            </button>
          </div>

          {pendingStudents.length === 0 ? (
            <div className="empty-state">All student requests have been reviewed.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Requested</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingStudents.slice(0, 5).map((student) => (
                    <tr key={student.id}>
                      <td>
                        <strong>{student.name}</strong>
                        <div className="stat-note">{student.email}</div>
                      </td>
                      <td>{formatDate(student.requestedAt)}</td>
                      <td>
                        <div className="course-actions">
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            disabled={busyStudentId === student.id}
                            onClick={() =>
                              handleStudentAction(student.id, STUDENT_STATUS.APPROVED)
                            }
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            disabled={busyStudentId === student.id}
                            onClick={() =>
                              handleStudentAction(student.id, STUDENT_STATUS.REVOKED)
                            }
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="panel-card">
          <div className="panel-header">
            <h2>Main Courses</h2>
            <button type="button" className="btn btn-sm" onClick={() => onNavigate('courses')}>
              Open Course Manager
            </button>
          </div>

          {courses.length === 0 ? (
            <div className="empty-state">
              <p>No courses in Firestore yet.</p>
              <div className="course-actions" style={{ justifyContent: 'center', marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={seeding}
                  onClick={handleSeed}
                >
                  {seeding ? 'Creating...' : 'Create Starter Long & Short Courses'}
                </button>
              </div>
            </div>
          ) : (
            <div className="form-stack">
              {courses.slice(0, 4).map((course) => (
                <div key={course.id} className="video-item">
                  <div className="video-main">
                    <div className="course-card-top">
                      <span
                        className={`badge ${
                          course.format === COURSE_FORMATS.LONG_FORM ? 'badge-long' : 'badge-short'
                        }`}
                      >
                        {course.format === COURSE_FORMATS.LONG_FORM ? 'Long-Form' : 'Short-Form'}
                      </span>
                      <span className="stat-note">{course.videoCount ?? 0} videos</span>
                    </div>
                    <h4 style={{ marginTop: 8 }}>{course.title}</h4>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      onSelectCourse(course.id)
                      onNavigate('courses')
                    }}
                  >
                    Videos
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
