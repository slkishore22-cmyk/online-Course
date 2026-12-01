import { useEffect, useState } from 'react'
import './App.css'
import AdminLogin from './components/AdminLogin'
import CoursesView from './components/CoursesView'
import OverviewView from './components/OverviewView'
import StudentsView from './components/StudentsView'
import {
  checkIsAdmin,
  createCourse,
  createStudentRecord,
  deleteCourse,
  forceSignOutStudent,
  getFriendlyFirebaseError,
  seedStarterCourses,
  signOutAdmin,
  STUDENT_STATUS,
  subscribeToAuth,
  subscribeToCourses,
  subscribeToStudents,
  subscribeToStudentSessions,
  toggleCoursePublish,
  updateCourse,
  updateStudentStatus,
} from './services/firebasePlatformService'

const PAGE_TITLES = {
  overview: {
    title: 'Admin Overview',
    subtitle: 'Monitor courses, sub-recorded videos, and one-time student approvals.',
  },
  courses: {
    title: 'Courses & Video Manager',
    subtitle: 'Organize Long-Form and Short-Form courses and upload recorded lessons.',
  },
  students: {
    title: 'Student Approvals',
    subtitle: 'One-time validation for first-time students. No payment controls.',
  },
}

export default function App() {
  const [authState, setAuthState] = useState({
    loading: true,
    user: null,
    isAdmin: false,
    adminRecord: null,
    error: null,
  })
  const [courses, setCourses] = useState([])
  const [students, setStudents] = useState([])
  const [sessionsById, setSessionsById] = useState({})
  const [dataError, setDataError] = useState('')

  const [activeTab, setActiveTab] = useState('overview')
  const [selectedCourseId, setSelectedCourseId] = useState(null)

  useEffect(() => {
    const unsubscribe = subscribeToAuth(({ user, isAdmin, adminRecord, error }) => {
      setAuthState({
        loading: false,
        user,
        isAdmin,
        adminRecord,
        error,
      })
    })
    return () => unsubscribe()
  }, [])

  useEffect(() => {
    if (!authState.user || !authState.isAdmin) {
      setCourses([])
      setStudents([])
      setSessionsById({})
      return
    }

    setDataError('')
    const unsubCourses = subscribeToCourses(
      (items) => setCourses(items),
      (err) => setDataError(getFriendlyFirebaseError(err)),
    )
    const unsubStudents = subscribeToStudents(
      (items) => setStudents(items),
      (err) => setDataError(getFriendlyFirebaseError(err)),
    )
    const unsubSessions = subscribeToStudentSessions(
      (map) => setSessionsById(map),
      () => {},
    )

    return () => {
      unsubCourses()
      unsubStudents()
      unsubSessions()
    }
  }, [authState.user, authState.isAdmin])

  async function handleRecheckAdmin() {
    if (!authState.user) return
    try {
      const isAdmin = await checkIsAdmin(authState.user.uid)
      setAuthState((prev) => ({ ...prev, isAdmin, error: null }))
    } catch (err) {
      setAuthState((prev) => ({ ...prev, isAdmin: false, error: err }))
    }
  }

  async function handleSignOut() {
    await signOutAdmin()
    setSelectedCourseId(null)
    setActiveTab('overview')
  }

  if (authState.loading) {
    return (
      <div className="login-shell">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <p className="stat-note">Connecting to Firebase...</p>
        </div>
      </div>
    )
  }

  if (!authState.user || !authState.isAdmin) {
    return (
      <AdminLogin
        pendingUser={authState.user}
        authError={authState.error}
        onRecheckAdmin={handleRecheckAdmin}
        onSignOut={handleSignOut}
      />
    )
  }

  const pendingCount = students.filter(
    (s) => s.status === STUDENT_STATUS.PENDING,
  ).length

  const headerMeta = PAGE_TITLES[activeTab]

  return (
    <div className="admin-shell">
      <aside className="sidebar">
        <div>
          <div className="brand-mark">
            <div className="brand-icon">CF</div>
            <div>
              <div className="brand-name">CourseFlow</div>
              <div className="brand-sub">Admin Panel</div>
            </div>
          </div>

          <nav className="nav-list" aria-label="Admin Navigation">
            <button
              type="button"
              className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => {
                setSelectedCourseId(null)
                setActiveTab('overview')
              }}
            >
              <span>Overview</span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeTab === 'courses' ? 'active' : ''}`}
              onClick={() => setActiveTab('courses')}
            >
              <span>Courses &amp; Videos</span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeTab === 'students' ? 'active' : ''}`}
              onClick={() => {
                setSelectedCourseId(null)
                setActiveTab('students')
              }}
            >
              <span>Student Approvals</span>
              {pendingCount > 0 && <span className="nav-badge">{pendingCount}</span>}
            </button>
          </nav>
        </div>

        <div className="sidebar-footer">
          <span
            className="mode-pill"
            style={{ background: 'rgba(16, 185, 129, 0.18)', color: '#6ee7b7' }}
          >
            Firebase Live · course-de728
          </span>
          <div className="admin-chip">
            <strong>Signed in as Admin</strong>
            {authState.user.email}
          </div>
          <button type="button" className="btn btn-ghost-dark btn-sm" onClick={handleSignOut}>
            Sign Out
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            <h1>{headerMeta.title}</h1>
            <p>{headerMeta.subtitle}</p>
          </div>
        </header>

        <div className="content-body">
          {dataError && <div className="error-banner">{dataError}</div>}

          {activeTab === 'overview' && (
            <OverviewView
              courses={courses}
              students={students}
              onNavigate={setActiveTab}
              onSelectCourse={setSelectedCourseId}
              onUpdateStudentStatus={updateStudentStatus}
              onSeedStarterCourses={seedStarterCourses}
            />
          )}

          {activeTab === 'courses' && (
            <CoursesView
              courses={courses}
              selectedCourseId={selectedCourseId}
              onSelectCourse={setSelectedCourseId}
              onCreateCourse={createCourse}
              onUpdateCourse={updateCourse}
              onDeleteCourse={deleteCourse}
              onTogglePublish={toggleCoursePublish}
              onSeedStarterCourses={seedStarterCourses}
            />
          )}

          {activeTab === 'students' && (
            <StudentsView
              students={students}
              sessionsById={sessionsById}
              onUpdateStudentStatus={updateStudentStatus}
              onForceSignOutStudent={forceSignOutStudent}
              onCreateTestStudent={createStudentRecord}
            />
          )}
        </div>
      </main>
    </div>
  )
}
