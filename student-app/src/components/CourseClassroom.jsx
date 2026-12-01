import { useEffect, useRef, useState } from 'react'
import {
  COURSE_FORMATS,
  fetchProtectedStreamUrl,
  getFriendlyError,
  subscribeToCourseVideos,
} from '../services/studentService'

const WATERMARK_POSITIONS = [
  { top: '12%', left: '8%' },
  { top: '14%', left: '56%' },
  { top: '48%', left: '32%' },
  { top: '74%', left: '12%' },
  { top: '72%', left: '54%' },
]

function loadWatchedIds(userUid) {
  try {
    const raw = localStorage.getItem(`learnhub_watched_${userUid}`)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export default function CourseClassroom({
  course,
  userUid,
  studentEmail,
  onVpnBlocked,
  onBack,
}) {
  const [videos, setVideos] = useState([])
  const [loadingLessons, setLoadingLessons] = useState(true)
  const [lessonsError, setLessonsError] = useState('')

  const [selectedVideoId, setSelectedVideoId] = useState(null)
  const [retryNonce, setRetryNonce] = useState(0)
  const [streamState, setStreamState] = useState({
    videoId: null,
    url: '',
    loading: false,
    error: '',
  })
  const [watchedMap, setWatchedMap] = useState(() => loadWatchedIds(userUid))
  const [wmIndex, setWmIndex] = useState(0)
  const [shieldReason, setShieldReason] = useState('')

  const stageRef = useRef(null)
  const videoRef = useRef(null)

  useEffect(() => {
    const unsubscribe = subscribeToCourseVideos(
      course.id,
      (items) => {
        setVideos(items)
        setLessonsError('')
        setLoadingLessons(false)
      },
      (err) => {
        setLessonsError(getFriendlyError(err))
        setLoadingLessons(false)
      },
    )
    return () => unsubscribe()
  }, [course.id])

  // Move student watermark periodically to deter screen recording / sharing
  useEffect(() => {
    const timer = setInterval(() => {
      setWmIndex((i) => (i + 1) % WATERMARK_POSITIONS.length)
    }, 6000)
    return () => clearInterval(timer)
  }, [])

  // Block browser display-capture API inside classroom & shield video on focus loss / PrintScreen
  useEffect(() => {
    const mediaDevices = navigator.mediaDevices
    const originalGetDisplayMedia = mediaDevices?.getDisplayMedia?.bind(mediaDevices)
    if (mediaDevices && originalGetDisplayMedia) {
      try {
        mediaDevices.getDisplayMedia = () =>
          Promise.reject(
            new DOMException('Screen capture is disabled for course videos.', 'NotAllowedError'),
          )
      } catch {
        // Ignore read-only property in strict environments
      }
    }

    function activateShield(reason) {
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause()
      }
      setShieldReason(reason)
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        activateShield('Playback paused while this tab is in the background.')
      }
    }

    function handleKeyDown(e) {
      const key = e.key?.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && (key === 's' || key === 'u' || key === 'p')) {
        e.preventDefault()
      }
      if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && (key === 'i' || key === 'j' || key === 'c'))) {
        e.preventDefault()
      }
    }

    function handleKeyUp(e) {
      if (e.key === 'PrintScreen') {
        activateShield('Screen capture attempt detected. Video paused and hidden.')
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)

    return () => {
      if (mediaDevices && originalGetDisplayMedia) {
        try {
          mediaDevices.getDisplayMedia = originalGetDisplayMedia
        } catch {
          // Ignore restore error
        }
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [])

  const sortedVideos = [...videos].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const activeVideo =
    sortedVideos.find((v) => v.id === selectedVideoId) || sortedVideos[0] || null
  const activeIndex = activeVideo
    ? sortedVideos.findIndex((v) => v.id === activeVideo.id)
    : -1

  const activeVideoId = activeVideo?.id || null

  useEffect(() => {
    if (!activeVideoId) return
    let cancelled = false

    function loadTicket(showLoading) {
      Promise.resolve()
        .then(() => {
          if (!cancelled && showLoading) {
            setStreamState({
              videoId: activeVideoId,
              url: '',
              loading: true,
              error: '',
            })
          }
          return fetchProtectedStreamUrl(course.id, activeVideoId)
        })
        .then((url) => {
          if (!cancelled) {
            setStreamState({
              videoId: activeVideoId,
              url,
              loading: false,
              error: '',
            })
          }
        })
        .catch((err) => {
          if (cancelled) return
          if (err?.code === 'VPN_BLOCKED') {
            onVpnBlocked?.(err.message)
            return
          }
          setStreamState({
            videoId: activeVideoId,
            url: '',
            loading: false,
            error: getFriendlyError(err),
          })
        })
    }

    loadTicket(true)
    const refreshTimer = setInterval(() => loadTicket(false), 20 * 60 * 1000)

    return () => {
      cancelled = true
      clearInterval(refreshTimer)
    }
  }, [course.id, activeVideoId, retryNonce, onVpnBlocked])

  function markWatched(videoId, value = true) {
    setWatchedMap((prev) => {
      const next = { ...prev, [videoId]: value }
      try {
        localStorage.setItem(`learnhub_watched_${userUid}`, JSON.stringify(next))
      } catch {
        // Ignore storage quota errors
      }
      return next
    })
  }

  function handleToggleStageFullscreen() {
    const el = stageRef.current
    if (!el) return
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {})
    }
  }

  const currentStreamUrl =
    activeVideo && streamState.videoId === activeVideo.id ? streamState.url : ''
  const isStreamLoading =
    Boolean(activeVideo) &&
    (streamState.videoId !== activeVideo.id || streamState.loading)
  const streamError =
    activeVideo && streamState.videoId === activeVideo.id ? streamState.error : ''

  const wmPos = WATERMARK_POSITIONS[wmIndex]
  const shortUid = userUid ? userUid.slice(0, 8) : ''

  return (
    <>
      <div className="classroom-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={onBack}>
            &larr; All Courses
          </button>
          <h1 style={{ fontSize: 20, fontWeight: 700 }}>{course.title}</h1>
        </div>

        <span
          className={`badge ${
            course.format === COURSE_FORMATS.LONG_FORM ? 'badge-long' : 'badge-short'
          }`}
        >
          {course.format === COURSE_FORMATS.LONG_FORM ? 'Long-Form Course' : 'Short-Form Course'}
        </span>
      </div>

      {lessonsError && <div className="error-banner">{lessonsError}</div>}

      {loadingLessons ? (
        <div className="empty-card">Loading course lessons...</div>
      ) : sortedVideos.length === 0 ? (
        <div className="empty-card">No lessons have been uploaded to this course yet.</div>
      ) : (
        <div className="classroom-grid">
          <div className="theater-card" onContextMenu={(e) => e.preventDefault()}>
            <div ref={stageRef} className="player-stage">
              {isStreamLoading ? (
                <span>Authorizing secure video stream...</span>
              ) : streamError ? (
                <div style={{ padding: 20, textAlign: 'center' }}>
                  <p style={{ color: '#fca5a5', marginBottom: 10 }}>{streamError}</p>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setRetryNonce((n) => n + 1)}
                  >
                    Retry
                  </button>
                </div>
              ) : currentStreamUrl ? (
                <>
                  <video
                    ref={videoRef}
                    key={activeVideo.id}
                    className={`player-video ${shieldReason ? 'player-shielded' : ''}`}
                    src={currentStreamUrl}
                    controls
                    playsInline
                    controlsList="nodownload noplaybackrate"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    onDragStart={(e) => e.preventDefault()}
                    onEnded={() => markWatched(activeVideo.id, true)}
                    onError={(e) => {
                      const mediaErr = e.currentTarget.error
                      const codeLabel =
                        mediaErr?.code === 1
                          ? 'ABORTED'
                          : mediaErr?.code === 2
                            ? 'NETWORK_ERROR'
                            : mediaErr?.code === 3
                              ? 'DECODE_ERROR'
                              : mediaErr?.code === 4
                                ? 'FORMAT_OR_SOURCE_NOT_SUPPORTED'
                                : 'UNKNOWN'
                      setStreamState((prev) => ({
                        ...prev,
                        loading: false,
                        error: `Video playback failed (${codeLabel}). Check your connection/session or video codec.`,
                      }))
                    }}
                    preload="metadata"
                  />
                  <div
                    className="video-watermark"
                    style={{ top: wmPos.top, left: wmPos.left }}
                    aria-hidden="true"
                  >
                    {studentEmail} · {shortUid}
                  </div>
                  {shieldReason && (
                    <div className="player-shield-overlay">
                      <p>{shieldReason}</p>
                      <button
                        type="button"
                        className="btn btn-brand btn-sm"
                        onClick={() => {
                          setShieldReason('')
                          videoRef.current?.play().catch(() => {})
                        }}
                      >
                        Resume Video
                      </button>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {activeVideo && (
              <>
                <div className="lesson-details">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <h2>
                      {activeIndex + 1}. {activeVideo.title}
                    </h2>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={handleToggleStageFullscreen}
                      >
                        Fullscreen
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${watchedMap[activeVideo.id] ? 'btn-brand' : ''}`}
                        onClick={() =>
                          markWatched(activeVideo.id, !watchedMap[activeVideo.id])
                        }
                      >
                        {watchedMap[activeVideo.id] ? 'Completed' : 'Mark Completed'}
                      </button>
                    </div>
                  </div>
                  <div className="lesson-row-meta">
                    Duration: {activeVideo.duration || '00:00'} · Locked to 1 device · VPN blocked
                  </div>
                  {activeVideo.notes && (
                    <p style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
                      {activeVideo.notes}
                    </p>
                  )}
                </div>

                <div className="lesson-nav">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={activeIndex <= 0}
                    onClick={() => {
                      setShieldReason('')
                      setSelectedVideoId(sortedVideos[activeIndex - 1].id)
                    }}
                  >
                    &larr; Previous Lesson
                  </button>
                  <button
                    type="button"
                    className="btn btn-brand btn-sm"
                    disabled={activeIndex >= sortedVideos.length - 1}
                    onClick={() => {
                      setShieldReason('')
                      setSelectedVideoId(sortedVideos[activeIndex + 1].id)
                    }}
                  >
                    Next Lesson &rarr;
                  </button>
                </div>
              </>
            )}
          </div>

          <aside className="playlist-card">
            <div className="playlist-header">
              <h3>Course Lessons ({sortedVideos.length})</h3>
            </div>

            <div className="lesson-list">
              {sortedVideos.map((video, index) => {
                const isActive = activeVideo?.id === video.id
                const isDone = Boolean(watchedMap[video.id])
                return (
                  <button
                    key={video.id}
                    type="button"
                    className={`lesson-row ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setShieldReason('')
                      setSelectedVideoId(video.id)
                    }}
                  >
                    <span className="lesson-row-left">
                      <span className="lesson-num">{isDone ? '✓' : index + 1}</span>
                      <span className="lesson-row-title">{video.title}</span>
                    </span>
                    <span className="lesson-row-meta">{video.duration || '00:00'}</span>
                  </button>
                )
              })}
            </div>
          </aside>
        </div>
      )}
    </>
  )
}
