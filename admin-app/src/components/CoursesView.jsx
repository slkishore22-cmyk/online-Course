import { useEffect, useState } from 'react'
import {
  COURSE_FORMATS,
  getFriendlyFirebaseError,
} from '../services/firebasePlatformService'
import CourseVideoManager from './CourseVideoManager'

const EMPTY_FORM = {
  title: '',
  format: COURSE_FORMATS.LONG_FORM,
  description: '',
  status: 'draft',
}

export default function CoursesView({
  courses,
  selectedCourseId,
  onSelectCourse,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
  onTogglePublish,
  onSeedStarterCourses,
}) {
  const [formatFilter, setFormatFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [editingCourse, setEditingCourse] = useState(null)
  const [showModal, setShowModal] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    if (!showModal) return
    function onKeyDown(e) {
      if (e.key === 'Escape' && !saving) {
        setShowModal(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showModal, saving])

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || null

  if (selectedCourse) {
    return (
      <CourseVideoManager
        key={selectedCourse.id}
        course={selectedCourse}
        onBack={() => onSelectCourse(null)}
        onTogglePublish={onTogglePublish}
      />
    )
  }

  const filteredCourses = courses.filter((course) => {
    const matchesFormat = formatFilter === 'all' || course.format === formatFilter
    const q = search.trim().toLowerCase()
    const matchesSearch =
      !q ||
      (course.title || '').toLowerCase().includes(q) ||
      (course.description || '').toLowerCase().includes(q)
    return matchesFormat && matchesSearch
  })

  function openCreateModal() {
    setEditingCourse(null)
    setForm({
      ...EMPTY_FORM,
      format:
        formatFilter === COURSE_FORMATS.SHORT_FORM
          ? COURSE_FORMATS.SHORT_FORM
          : COURSE_FORMATS.LONG_FORM,
    })
    setError('')
    setShowModal(true)
  }

  function openEditModal(course) {
    setEditingCourse(course)
    setForm({
      title: course.title || '',
      format: course.format || COURSE_FORMATS.LONG_FORM,
      description: course.description || '',
      status: course.status || 'draft',
    })
    setError('')
    setShowModal(true)
  }

  async function handleSaveCourse(e) {
    e.preventDefault()
    if (!form.title.trim()) {
      setError('Course title is required.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const payload = {
        title: form.title.trim(),
        format: form.format,
        description: form.description.trim(),
        status: form.status,
      }
      if (editingCourse) {
        await onUpdateCourse(editingCourse.id, payload)
      } else {
        await onCreateCourse(payload)
      }
      setShowModal(false)
    } catch (err) {
      setError(getFriendlyFirebaseError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(course) {
    const count = course.videoCount ?? 0
    const confirmed = window.confirm(
      `Delete "${course.title}"${count > 0 ? ` and all ${count} video(s)` : ''}?`,
    )
    if (!confirmed) return

    setDeletingId(course.id)
    setActionError('')
    try {
      await onDeleteCourse(course.id)
    } catch (err) {
      setActionError(getFriendlyFirebaseError(err))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <>
      {actionError && <div className="error-banner">{actionError}</div>}

      <div className="toolbar">
        <div className="tab-group">
          <button
            type="button"
            className={`tab-btn ${formatFilter === 'all' ? 'active' : ''}`}
            onClick={() => setFormatFilter('all')}
          >
            All Courses ({courses.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${formatFilter === COURSE_FORMATS.LONG_FORM ? 'active' : ''}`}
            onClick={() => setFormatFilter(COURSE_FORMATS.LONG_FORM)}
          >
            Long-Form ({courses.filter((c) => c.format === COURSE_FORMATS.LONG_FORM).length})
          </button>
          <button
            type="button"
            className={`tab-btn ${formatFilter === COURSE_FORMATS.SHORT_FORM ? 'active' : ''}`}
            onClick={() => setFormatFilter(COURSE_FORMATS.SHORT_FORM)}
          >
            Short-Form ({courses.filter((c) => c.format === COURSE_FORMATS.SHORT_FORM).length})
          </button>
        </div>

        <div className="topbar-actions">
          <input
            type="search"
            className="search-input"
            placeholder="Search main courses..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className="btn btn-primary" onClick={openCreateModal}>
            + New Main Course
          </button>
        </div>
      </div>

      {filteredCourses.length === 0 ? (
        <div className="panel-card empty-state">
          <p>
            No courses match your current filter. Click <strong>+ New Main Course</strong> to create one.
          </p>
          {courses.length === 0 && (
            <div className="course-actions" style={{ justifyContent: 'center', marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onSeedStarterCourses}
              >
                Create Starter Long &amp; Short Courses
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="courses-grid">
          {filteredCourses.map((course) => (
            <div key={course.id} className="course-card">
              <div>
                <div className="course-card-top">
                  <span
                    className={`badge ${
                      course.format === COURSE_FORMATS.LONG_FORM ? 'badge-long' : 'badge-short'
                    }`}
                  >
                    {course.format === COURSE_FORMATS.LONG_FORM ? 'Long-Form' : 'Short-Form'}
                  </span>
                  <span
                    className={`badge ${
                      course.status === 'published' ? 'badge-published' : 'badge-draft'
                    }`}
                  >
                    {course.status === 'published' ? 'Published' : 'Draft'}
                  </span>
                </div>

                <h3>{course.title}</h3>
                <p>{course.description || 'No description added yet.'}</p>
              </div>

              <div>
                <div className="course-meta">
                  <span>{course.videoCount ?? 0} sub-recorded videos</span>
                </div>
                <div className="course-actions" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onSelectCourse(course.id)}
                  >
                    Manage Videos
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => openEditModal(course)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    disabled={deletingId === course.id}
                    onClick={() => handleDelete(course)}
                  >
                    {deletingId === course.id ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setShowModal(false)
          }}
        >
          <div className="modal-card">
            <div className="panel-header">
              <h2>{editingCourse ? 'Edit Main Course' : 'Create Main Course'}</h2>
              <button
                type="button"
                className="btn btn-sm"
                disabled={saving}
                onClick={() => setShowModal(false)}
              >
                Close
              </button>
            </div>

            <form className="form-stack" onSubmit={handleSaveCourse}>
              {error && <div className="error-banner">{error}</div>}

              <div className="field">
                <label htmlFor="course-title">Course Title</label>
                <input
                  id="course-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="e.g. Advanced React Patterns"
                  disabled={saving}
                />
              </div>

              <div className="form-row">
                <div className="field">
                  <label htmlFor="course-format">Course Type</label>
                  <select
                    id="course-format"
                    value={form.format}
                    onChange={(e) => setForm((f) => ({ ...f, format: e.target.value }))}
                    disabled={saving}
                  >
                    <option value={COURSE_FORMATS.LONG_FORM}>Long-Form Course</option>
                    <option value={COURSE_FORMATS.SHORT_FORM}>Short-Form Course</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="course-status">Visibility</label>
                  <select
                    id="course-status"
                    value={form.status}
                    onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                    disabled={saving}
                  >
                    <option value="draft">Draft (Hidden from Students)</option>
                    <option value="published">Published (Visible to Approved)</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="course-desc">Description</label>
                <textarea
                  id="course-desc"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="What will students learn in this course?"
                  disabled={saving}
                />
              </div>

              <div className="course-actions" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={saving}
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingCourse ? 'Save Changes' : 'Create Course'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
