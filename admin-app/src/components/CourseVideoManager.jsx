import { useEffect, useRef, useState } from 'react'
import {
  COURSE_FORMATS,
  deleteCourseVideo,
  fetchVideoStreamUrl,
  getFriendlyFirebaseError,
  reorderCourseVideos,
  startVideoUpload,
  subscribeToCourseVideos,
  updateCourseVideo,
} from '../services/firebasePlatformService'
import {
  formatDate,
  formatFileSize,
  formatVideoDuration,
  isSupportedVideoFile,
} from '../utils/formatters'

export default function CourseVideoManager({
  course,
  onBack,
  onTogglePublish,
}) {
  const [videos, setVideos] = useState([])
  const [loadingVideos, setLoadingVideos] = useState(true)
  const [listError, setListError] = useState('')

  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [duration, setDuration] = useState('')
  const [durationSeconds, setDurationSeconds] = useState(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [uploadInfo, setUploadInfo] = useState(null)
  const [uploadError, setUploadError] = useState('')

  const [streamUrls, setStreamUrls] = useState({})
  const [loadingPreviewId, setLoadingPreviewId] = useState(null)

  const [busyVideoId, setBusyVideoId] = useState(null)
  const [editingVideo, setEditingVideo] = useState(null)
  const [editForm, setEditForm] = useState({ title: '', duration: '', notes: '' })
  const [savingEdit, setSavingEdit] = useState(false)

  const fileInputRef = useRef(null)
  const cancelUploadRef = useRef(null)
  const probeUrlRef = useRef(null)
  const uploadStartedAtRef = useRef(null)

  useEffect(() => {
    const unsubscribe = subscribeToCourseVideos(
      course.id,
      (items) => {
        setVideos(items)
        setListError('')
        setLoadingVideos(false)
      },
      (err) => {
        setListError(getFriendlyFirebaseError(err))
        setLoadingVideos(false)
      },
    )
    return () => unsubscribe()
  }, [course.id])

  useEffect(() => {
    return () => {
      if (cancelUploadRef.current) {
        cancelUploadRef.current()
      }
      if (probeUrlRef.current) {
        URL.revokeObjectURL(probeUrlRef.current)
        probeUrlRef.current = null
      }
    }
  }, [])

  const isUploading = uploadInfo !== null

  useEffect(() => {
    if (!isUploading) return
    function handleBeforeUnload(e) {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isUploading])

  function handleFileChange(e) {
    const file = e.target.files?.[0]
    if (!file) return

    if (!isSupportedVideoFile(file)) {
      setSelectedFile(null)
      setDuration('')
      setDurationSeconds(null)
      setUploadError(
        'Please select a valid video file (.mp4, .mov, .webm, .mkv, .m4v, .avi).',
      )
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    if (probeUrlRef.current) {
      URL.revokeObjectURL(probeUrlRef.current)
      probeUrlRef.current = null
    }

    setSelectedFile(file)
    setUploadError('')
    setDuration('')
    setDurationSeconds(null)

    if (!title.trim()) {
      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ')
      setTitle(cleanName)
    }

    const probeUrl = URL.createObjectURL(file)
    probeUrlRef.current = probeUrl
    const videoEl = document.createElement('video')
    videoEl.preload = 'metadata'
    videoEl.src = probeUrl
    videoEl.onloadedmetadata = () => {
      const secs = Number.isFinite(videoEl.duration) ? Math.round(videoEl.duration) : null
      setDurationSeconds(secs)
      setDuration(formatVideoDuration(videoEl.duration))
      if (probeUrlRef.current === probeUrl) {
        URL.revokeObjectURL(probeUrl)
        probeUrlRef.current = null
      }
    }
    videoEl.onerror = () => {
      if (probeUrlRef.current === probeUrl) {
        URL.revokeObjectURL(probeUrl)
        probeUrlRef.current = null
      }
    }
  }

  async function handleUploadSubmit(e) {
    e.preventDefault()
    if (!title.trim()) {
      setUploadError('Enter a video title before uploading.')
      return
    }
    if (!selectedFile) {
      setUploadError('Select a recorded video file from your computer.')
      return
    }

    setUploadError('')
    uploadStartedAtRef.current = Date.now()
    setUploadInfo({
      percent: 0,
      bytesTransferred: 0,
      totalBytes: selectedFile.size,
      speedBytesPerSec: 0,
    })

    const nextOrder =
      videos.length > 0 ? Math.max(...videos.map((v) => v.order ?? 0)) + 1 : 1

    const { cancel, promise } = startVideoUpload({
      courseId: course.id,
      file: selectedFile,
      title: title.trim(),
      notes: notes.trim(),
      duration: duration.trim() || '00:00',
      durationSeconds,
      nextOrder,
      onProgress: (info) => {
        const elapsedSec = Math.max(
          0.3,
          (Date.now() - (uploadStartedAtRef.current || Date.now())) / 1000,
        )
        setUploadInfo({
          ...info,
          speedBytesPerSec: info.bytesTransferred / elapsedSec,
        })
      },
    })

    cancelUploadRef.current = cancel

    try {
      await promise
      setTitle('')
      setNotes('')
      setDuration('')
      setDurationSeconds(null)
      setSelectedFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    } catch (err) {
      setUploadError(getFriendlyFirebaseError(err))
    } finally {
      cancelUploadRef.current = null
      uploadStartedAtRef.current = null
      setUploadInfo(null)
    }
  }

  function handleCancelUpload() {
    if (cancelUploadRef.current) {
      cancelUploadRef.current()
    }
  }

  async function handleTogglePreview(video) {
    if (streamUrls[video.id]) {
      setStreamUrls((prev) => {
        const next = { ...prev }
        delete next[video.id]
        return next
      })
      return
    }

    setLoadingPreviewId(video.id)
    setListError('')
    try {
      const signedUrl = await fetchVideoStreamUrl(course.id, video.id)
      setStreamUrls((prev) => ({ ...prev, [video.id]: signedUrl }))
    } catch (err) {
      setListError(getFriendlyFirebaseError(err))
    } finally {
      setLoadingPreviewId(null)
    }
  }

  async function handleReorder(videoId, direction) {
    const sorted = [...videos].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const idx = sorted.findIndex((v) => v.id === videoId)
    const targetIdx = idx + direction
    if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return

    const reordered = [...sorted]
    const temp = reordered[idx]
    reordered[idx] = reordered[targetIdx]
    reordered[targetIdx] = temp

    setBusyVideoId(videoId)
    setListError('')
    try {
      await reorderCourseVideos(course.id, reordered)
    } catch (err) {
      setListError(getFriendlyFirebaseError(err))
    } finally {
      setBusyVideoId(null)
    }
  }

  async function handleDelete(video) {
    const confirmed = window.confirm(
      `Delete video "${video.title}"? This removes the file from your private video server too.`,
    )
    if (!confirmed) return

    const remaining = [...videos]
      .filter((v) => v.id !== video.id)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

    setBusyVideoId(video.id)
    setListError('')
    try {
      await deleteCourseVideo(course.id, video, remaining)
      setStreamUrls((prev) => {
        const next = { ...prev }
        delete next[video.id]
        return next
      })
    } catch (err) {
      setListError(getFriendlyFirebaseError(err))
    } finally {
      setBusyVideoId(null)
    }
  }

  function openEditVideo(video) {
    setEditingVideo(video)
    setEditForm({
      title: video.title || '',
      duration: video.duration || '00:00',
      notes: video.notes || '',
    })
  }

  async function handleSaveVideoEdit(e) {
    e.preventDefault()
    if (!editingVideo || !editForm.title.trim()) return

    setSavingEdit(true)
    setListError('')
    try {
      await updateCourseVideo(course.id, editingVideo.id, {
        title: editForm.title.trim(),
        duration: editForm.duration.trim() || '00:00',
        notes: editForm.notes.trim(),
      })
      setEditingVideo(null)
    } catch (err) {
      setListError(getFriendlyFirebaseError(err))
    } finally {
      setSavingEdit(false)
    }
  }

  const sortedVideos = [...videos].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

  return (
    <>
      <div className="toolbar">
        <div className="breadcrumb">
          <button
            type="button"
            className="btn btn-sm"
            disabled={isUploading}
            onClick={onBack}
            title={isUploading ? 'Cancel or finish active upload first' : undefined}
          >
            &larr; Back to Main Courses
          </button>
          <span>/</span>
          <strong>{course.title}</strong>
        </div>

        <div className="course-actions">
          <span
            className={`badge ${
              course.format === COURSE_FORMATS.LONG_FORM ? 'badge-long' : 'badge-short'
            }`}
          >
            {course.format === COURSE_FORMATS.LONG_FORM ? 'Long-Form Course' : 'Short-Form Course'}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onTogglePublish(course.id, course.status)}
          >
            {course.status === 'published' ? 'Published (Switch to Draft)' : 'Draft (Publish Course)'}
          </button>
        </div>
      </div>

      {listError && <div className="error-banner">{listError}</div>}

      <div className="split-grid">
        <div className="panel-card">
          <div className="panel-header">
            <h2>Sub-Recorded Videos ({sortedVideos.length})</h2>
          </div>

          {loadingVideos ? (
            <div className="empty-state">Loading videos from Firestore...</div>
          ) : sortedVideos.length === 0 ? (
            <div className="empty-state">
              No videos uploaded under this{' '}
              {course.format === COURSE_FORMATS.LONG_FORM ? 'Long-Form' : 'Short-Form'} course yet.
              Upload any short or multi-hour video from your computer on the right.
            </div>
          ) : (
            <div>
              {sortedVideos.map((video, index) => {
                const sizeBytes =
                  video.fileSizeBytes ?? Math.round((video.fileSizeMB || 0) * 1024 * 1024)
                const previewUrl = streamUrls[video.id]
                const isPrivateFile =
                  video.provider === 'private-server' || Boolean(video.storageKey)

                return (
                  <div key={video.id} className="video-item">
                    <div className="video-order">{index + 1}</div>
                    <div className="video-main">
                      <h4>{video.title}</h4>
                      {video.notes && <p className="stat-note">{video.notes}</p>}
                      <div className="video-meta-row">
                        <span>File: {video.fileName || 'video'}</span>
                        <span>Duration: {video.duration || '00:00'}</span>
                        {sizeBytes > 0 && <span>Size: {formatFileSize(sizeBytes)}</span>}
                        <span>Uploaded: {formatDate(video.uploadedAt)}</span>
                      </div>

                      {isPrivateFile && (
                        <div style={{ marginTop: 10 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={loadingPreviewId === video.id}
                            onClick={() => handleTogglePreview(video)}
                          >
                            {loadingPreviewId === video.id
                              ? 'Authorizing Stream...'
                              : previewUrl
                                ? 'Hide Preview'
                                : 'Play Preview'}
                          </button>
                        </div>
                      )}

                      {previewUrl && (
                        <video
                          className="video-preview-player"
                          controls
                          autoPlay
                          controlsList="nodownload"
                          disablePictureInPicture
                          onContextMenu={(e) => e.preventDefault()}
                          preload="metadata"
                          src={previewUrl}
                        />
                      )}
                    </div>

                    <div className="course-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={index === 0 || busyVideoId === video.id}
                        onClick={() => handleReorder(video.id, -1)}
                        title="Move Up"
                      >
                        &uarr;
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={index === sortedVideos.length - 1 || busyVideoId === video.id}
                        onClick={() => handleReorder(video.id, 1)}
                        title="Move Down"
                      >
                        &darr;
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busyVideoId === video.id}
                        onClick={() => openEditVideo(video)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        disabled={busyVideoId === video.id}
                        onClick={() => handleDelete(video)}
                      >
                        {busyVideoId === video.id ? '...' : 'Delete'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="panel-card">
          <div className="panel-header">
            <h2>Upload Recorded Video</h2>
          </div>

          <form className="form-stack" onSubmit={handleUploadSubmit}>
            {uploadError && <div className="error-banner">{uploadError}</div>}

            <div className="field">
              <label htmlFor="video-file">
                Select Local Video File (Any Length · MP4, MOV, WebM, MKV, M4V, AVI)
              </label>
              <input
                ref={fileInputRef}
                id="video-file"
                type="file"
                accept="video/*,.mkv,.mov,.avi,.m4v,.webm,.mp4,.3gp,.mpeg"
                onChange={handleFileChange}
                disabled={isUploading}
              />
              {selectedFile && (
                <span className="stat-note">
                  Selected: {selectedFile.name} ({formatFileSize(selectedFile.size)})
                </span>
              )}
            </div>

            <div className="field">
              <label htmlFor="video-title">Video Title</label>
              <input
                id="video-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. 01. Introduction & Architecture"
                disabled={isUploading}
              />
            </div>

            <div className="field">
              <label htmlFor="video-duration">Duration (mm:ss or hh:mm:ss)</label>
              <input
                id="video-duration"
                type="text"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                placeholder="Auto-detected (supports multi-hour hh:mm:ss)"
                disabled={isUploading}
              />
            </div>

            <div className="field">
              <label htmlFor="video-notes">Lesson Notes</label>
              <textarea
                id="video-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Short summary students see below the video player"
                disabled={isUploading}
              />
            </div>

            <div className="demo-hint" style={{ marginTop: 0 }}>
              <strong>Private Server Storage:</strong> Videos stream directly from your computer to your
              private Node.js server disk (no YouTube, no public links). Only signed-in{' '}
              <strong>Approved</strong> students on <strong>Published</strong> courses receive short-lived
              signed stream tickets.
            </div>

            {uploadInfo && (
              <div className="field">
                <label>
                  Uploading to Private Server: {uploadInfo.percent}% (
                  {formatFileSize(uploadInfo.bytesTransferred)} /{' '}
                  {formatFileSize(uploadInfo.totalBytes)}
                  {uploadInfo.speedBytesPerSec > 0
                    ? ` · ${formatFileSize(uploadInfo.speedBytesPerSec)}/s`
                    : ''}
                  )
                </label>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${uploadInfo.percent}%` }} />
                </div>
              </div>
            )}

            <div className="course-actions">
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={isUploading}
              >
                {uploadInfo
                  ? `Uploading (${uploadInfo.percent}%)...`
                  : 'Upload to Private Video Server'}
              </button>
              {uploadInfo && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={handleCancelUpload}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {editingVideo && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingEdit) setEditingVideo(null)
          }}
        >
          <div className="modal-card">
            <div className="panel-header">
              <h2>Edit Video Details</h2>
              <button
                type="button"
                className="btn btn-sm"
                disabled={savingEdit}
                onClick={() => setEditingVideo(null)}
              >
                Close
              </button>
            </div>

            <form className="form-stack" onSubmit={handleSaveVideoEdit}>
              <div className="field">
                <label htmlFor="edit-video-title">Video Title</label>
                <input
                  id="edit-video-title"
                  type="text"
                  value={editForm.title}
                  onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                  disabled={savingEdit}
                />
              </div>

              <div className="field">
                <label htmlFor="edit-video-duration">Duration (mm:ss or hh:mm:ss)</label>
                <input
                  id="edit-video-duration"
                  type="text"
                  value={editForm.duration}
                  onChange={(e) => setEditForm((f) => ({ ...f, duration: e.target.value }))}
                  disabled={savingEdit}
                />
              </div>

              <div className="field">
                <label htmlFor="edit-video-notes">Lesson Notes</label>
                <textarea
                  id="edit-video-notes"
                  rows={3}
                  value={editForm.notes}
                  onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                  disabled={savingEdit}
                />
              </div>

              <div className="course-actions" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={savingEdit}
                  onClick={() => setEditingVideo(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
