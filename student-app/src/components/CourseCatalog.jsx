import { useState } from 'react'
import { COURSE_FORMATS } from '../services/studentService'

export default function CourseCatalog({
  courses,
  studentName,
  onSelectCourse,
}) {
  const [formatFilter, setFormatFilter] = useState('all')
  const [search, setSearch] = useState('')

  const longCount = courses.filter((c) => c.format === COURSE_FORMATS.LONG_FORM).length
  const shortCount = courses.filter((c) => c.format === COURSE_FORMATS.SHORT_FORM).length

  const filtered = courses.filter((course) => {
    const matchesFormat = formatFilter === 'all' || course.format === formatFilter
    const q = search.trim().toLowerCase()
    const matchesSearch =
      !q ||
      (course.title || '').toLowerCase().includes(q) ||
      (course.description || '').toLowerCase().includes(q)
    return matchesFormat && matchesSearch
  })

  return (
    <>
      <section className="hero-banner">
        <div>
          <h1>Welcome, {studentName}</h1>
          <p>
            Browse all published Long-Form and Short-Form recorded video courses unlocked for your
            account.
          </p>
        </div>
        <span className="badge badge-approved">Approved Access</span>
      </section>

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
            Long-Form ({longCount})
          </button>
          <button
            type="button"
            className={`tab-btn ${formatFilter === COURSE_FORMATS.SHORT_FORM ? 'active' : ''}`}
            onClick={() => setFormatFilter(COURSE_FORMATS.SHORT_FORM)}
          >
            Short-Form ({shortCount})
          </button>
        </div>

        <input
          type="search"
          className="search-input"
          placeholder="Search courses..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="empty-card">
          {courses.length === 0
            ? 'No published courses are available yet. Check back soon!'
            : 'No courses match your search filter.'}
        </div>
      ) : (
        <div className="catalog-grid">
          {filtered.map((course) => (
            <article key={course.id} className="course-card">
              <div>
                <div className="course-card-top">
                  <span
                    className={`badge ${
                      course.format === COURSE_FORMATS.LONG_FORM ? 'badge-long' : 'badge-short'
                    }`}
                  >
                    {course.format === COURSE_FORMATS.LONG_FORM ? 'Long-Form' : 'Short-Form'}
                  </span>
                  <span className="lesson-row-meta">{course.videoCount ?? 0} lessons</span>
                </div>

                <h2>{course.title}</h2>
                <p>{course.description || 'Recorded video series.'}</p>
              </div>

              <button
                type="button"
                className="btn btn-brand"
                onClick={() => onSelectCourse(course.id)}
              >
                Open Course &rarr;
              </button>
            </article>
          ))}
        </div>
      )}
    </>
  )
}
