import { useCallback, useEffect, useState } from 'react'
import './App.css'
import ApprovalPending from './components/ApprovalPending'
import CourseCatalog from './components/CourseCatalog'
import CourseClassroom from './components/CourseClassroom'
import StudentAuth from './components/StudentAuth'
import {
  checkNetworkVpnStatus,
  getFriendlyError,
  signOutStudent,
  STUDENT_STATUS,
  subscribeToPublishedCourses,
  subscribeToStudentAuth,
} from './services/studentService'

export default function App() {
  const [authState, setAuthState] = useState({
    loading: true,
    user: null,
    profile: null,
    error: null,
    kickedReason: '',
  })
  const [vpnState, setVpnState] = useState({
    checking: true,
    blocked: false,
    reason: '',
  })
  const [courses, setCourses] = useState([])
  const [coursesError, setCoursesError] = useState('')
  const [selectedCourseId, setSelectedCourseId] = useState(null)

  const runVpnCheck = useCallback(async () => {
    setVpnState((prev) => ({ ...prev, checking: true }))
    const res = await checkNetworkVpnStatus()
    setVpnState({
      checking: false,
      blocked: !res.allowed,
      reason: res.reason || '',
    })
  }, [])

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      runVpnCheck()
    }, 0)
    const interval = setInterval(runVpnCheck, 60 * 1000)
    return () => {
      clearTimeout(initialTimer)
      clearInterval(interval)
    }
  }, [runVpnCheck])

  useEffect(() => {
    const unsubscribe = subscribeToStudentAuth(
      ({ user, profile, error, kickedReason }) => {
        setAuthState((prev) => ({
          loading: false,
          user,
          profile,
          error,
          kickedReason: kickedReason || (user ? '' : prev.kickedReason),
        }))
      },
    )
    return () => unsubscribe()
  }, [])

  const handleVpnBlocked = useCallback((reason) => {
    setVpnState({ checking: false, blocked: true, reason })
  }, [])

  const isApproved =
    Boolean(authState.user) &&
    authState.profile?.status === STUDENT_STATUS.APPROVED

  useEffect(() => {
    if (!isApproved || vpnState.blocked) return
    const unsubscribe = subscribeToPublishedCourses(
      (items) => {
        setCourses(items)
        setCoursesError('')
      },
      (err) => setCoursesError(getFriendlyError(err)),
    )
    return () => unsubscribe()
  }, [isApproved, vpnState.blocked])

  async function handleSignOut() {
    setAuthState((prev) => ({ ...prev, kickedReason: '' }))
    await signOutStudent()
    setCourses([])
    setCoursesError('')
    setSelectedCourseId(null)
  }

  if (vpnState.blocked) {
    return (
      <div className="portal-center">
        <div className="gate-card">
          <div className="brand-row" style={{ justifyContent: 'center' }}>
            <div className="brand-badge">LH</div>
            <div style={{ textAlign: 'left' }}>
              <div className="brand-title">LearnHub</div>
              <div className="brand-tag">Network Security Check</div>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <span className="badge badge-revoked">VPN / Proxy Blocked</span>
          </div>

          <h1>VPN Access Is Not Allowed</h1>
          <p className="muted-sub">
            {vpnState.reason ||
              'Please disable your VPN, proxy, or datacenter tunnel to access LearnHub courses.'}
          </p>

          <button
            type="button"
            className="btn btn-brand"
            disabled={vpnState.checking}
            onClick={runVpnCheck}
          >
            {vpnState.checking ? 'Checking Network...' : 'Re-check Connection'}
          </button>
        </div>
      </div>
    )
  }

  if (authState.loading) {
    return (
      <div className="portal-center">
        <div className="gate-card">
          <p className="muted-sub" style={{ marginBottom: 0 }}>
            Loading Student Portal...
          </p>
        </div>
      </div>
    )
  }

  if (!authState.user) {
    return <StudentAuth sessionNotice={authState.kickedReason} />
  }

  if (!isApproved) {
    return (
      <ApprovalPending
        user={authState.user}
        profile={authState.profile}
        authError={authState.error ? getFriendlyError(authState.error) : ''}
        onSignOut={handleSignOut}
      />
    )
  }

  const activeCourse = courses.find((c) => c.id === selectedCourseId) || null
  const studentName =
    authState.profile?.name || authState.user.displayName || authState.user.email

  return (
    <div className="student-shell">
      <header className="top-navbar">
        <div className="brand-row">
          <div className="brand-badge">LH</div>
          <div>
            <div className="brand-title">LearnHub</div>
            <div className="brand-tag">Student Learning Portal</div>
          </div>
        </div>

        <div className="user-bar">
          <span className="student-pill">
            Signed in as <strong>{studentName}</strong> · 1-Device Lock Active
          </span>
          <button
            type="button"
            className="btn btn-nav-ghost btn-sm"
            onClick={handleSignOut}
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="page-wrap">
        {coursesError && <div className="error-banner">{coursesError}</div>}

        {activeCourse ? (
          <CourseClassroom
            key={activeCourse.id}
            course={activeCourse}
            userUid={authState.user.uid}
            studentEmail={authState.profile?.email || authState.user.email}
            onVpnBlocked={handleVpnBlocked}
            onBack={() => setSelectedCourseId(null)}
          />
        ) : (
          <CourseCatalog
            courses={courses}
            studentName={studentName}
            onSelectCourse={setSelectedCourseId}
          />
        )}
      </main>
    </div>
  )
}
