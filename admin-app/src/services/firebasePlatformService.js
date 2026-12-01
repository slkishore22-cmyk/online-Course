import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { auth, db } from '../firebase/config'
import { inferVideoMimeType } from '../utils/formatters'

export const VIDEO_SERVER_URL = (
  import.meta.env.VITE_VIDEO_SERVER_URL || 'http://127.0.0.1:4000'
).replace(/\/$/, '')

export const COURSE_FORMATS = {
  LONG_FORM: 'long-form',
  SHORT_FORM: 'short-form',
}

export const STUDENT_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REVOKED: 'revoked',
}

export function getFriendlyFirebaseError(error) {
  const code = error?.code || ''
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.'
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.'
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.'
    case 'auth/invalid-email':
      return 'Please enter a valid email address.'
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.'
    case 'permission-denied':
      return 'Firestore permission denied. Publish the updated firestore.rules in Firebase Console so your pending admin record can be read and created.'
    case 'video-server/canceled':
      return 'Video upload was canceled.'
    default:
      return error?.message || 'An unexpected error occurred.'
  }
}

async function getCurrentIdToken() {
  const user = auth.currentUser
  if (!user) {
    throw new Error('You must be signed in as an admin.')
  }
  return user.getIdToken()
}

async function createPendingAdminDoc(user) {
  await setDoc(doc(db, 'admins', user.uid), {
    email: user.email || '',
    isAdmin: false,
    role: 'admin',
    createdAt: serverTimestamp(),
  })
}

export async function checkIsAdmin(uid) {
  const adminRef = doc(db, 'admins', uid)
  const adminDoc = await getDoc(adminRef)
  if (!adminDoc.exists()) {
    if (auth.currentUser?.uid === uid) {
      await createPendingAdminDoc(auth.currentUser)
    }
    return false
  }
  return adminDoc.data()?.isAdmin === true
}

export function subscribeToAuth(callback) {
  let unsubscribeAdminDoc = null

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (unsubscribeAdminDoc) {
      unsubscribeAdminDoc()
      unsubscribeAdminDoc = null
    }

    if (!user) {
      callback({ user: null, isAdmin: false, adminRecord: null, error: null })
      return
    }

    const adminRef = doc(db, 'admins', user.uid)
    unsubscribeAdminDoc = onSnapshot(
      adminRef,
      async (snapshot) => {
        if (!snapshot.exists()) {
          try {
            await createPendingAdminDoc(user)
          } catch (err) {
            callback({ user, isAdmin: false, adminRecord: null, error: err })
          }
          return
        }

        const data = snapshot.data()
        callback({
          user,
          isAdmin: data?.isAdmin === true,
          adminRecord: { id: snapshot.id, ...data },
          error: null,
        })
      },
      (err) => {
        callback({ user, isAdmin: false, adminRecord: null, error: err })
      },
    )
  })

  return () => {
    if (unsubscribeAdminDoc) unsubscribeAdminDoc()
    unsubscribeAuth()
  }
}

export function signInAdmin(email, password) {
  return signInWithEmailAndPassword(auth, email, password)
}

export async function createAdminAuthAccount(email, password) {
  const credential = await createUserWithEmailAndPassword(auth, email, password)
  try {
    await createPendingAdminDoc(credential.user)
  } catch {
    // Live listener surfaces exact rules instructions if Firestore isn't ready yet
  }
  return credential
}

export function signOutAdmin() {
  return signOut(auth)
}

function normalizeDoc(snapshot) {
  return { id: snapshot.id, ...snapshot.data() }
}

export function subscribeToCourses(onData, onError) {
  const q = query(collection(db, 'courses'), orderBy('createdAt', 'desc'))
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map(normalizeDoc))
    },
    onError,
  )
}

export function subscribeToCourseVideos(courseId, onData, onError) {
  const q = query(
    collection(db, 'courses', courseId, 'videos'),
    orderBy('order', 'asc'),
  )
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map(normalizeDoc))
    },
    onError,
  )
}

export function subscribeToStudents(onData, onError) {
  const q = query(collection(db, 'students'), orderBy('requestedAt', 'desc'))
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map(normalizeDoc))
    },
    onError,
  )
}

export function subscribeToStudentSessions(onData, onError) {
  return onSnapshot(
    collection(db, 'studentSessions'),
    (snapshot) => {
      const map = {}
      snapshot.docs.forEach((docSnap) => {
        map[docSnap.id] = { id: docSnap.id, ...docSnap.data() }
      })
      onData(map)
    },
    onError,
  )
}

export async function createCourse({ title, format, description, status }) {
  const courseRef = doc(collection(db, 'courses'))
  const batch = writeBatch(db)
  batch.set(courseRef, {
    title,
    format,
    description,
    status,
    videoCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
  return courseRef.id
}

export async function updateCourse(courseId, updates) {
  await updateDoc(doc(db, 'courses', courseId), {
    ...updates,
    updatedAt: serverTimestamp(),
  })
}

export async function toggleCoursePublish(courseId, currentStatus) {
  const nextStatus = currentStatus === 'published' ? 'draft' : 'published'
  await updateDoc(doc(db, 'courses', courseId), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  })
}

async function deleteServerResource(urlPath) {
  try {
    const idToken = await getCurrentIdToken()
    const resp = await fetch(`${VIDEO_SERVER_URL}${urlPath}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    })
    if (!resp.ok && resp.status !== 404) {
      const data = await resp.json().catch(() => ({}))
      throw new Error(data.error || `Video server delete failed (${resp.status})`)
    }
  } catch (err) {
    // Allow Firestore cleanup if the server wasn't reachable for a non-uploaded item,
    // but surface explicit permission errors.
    if (err?.message?.includes('401') || err?.message?.includes('403')) {
      throw err
    }
  }
}

export async function deleteCourse(courseId) {
  await deleteServerResource(`/api/courses/${courseId}`)

  const videosSnap = await getDocs(collection(db, 'courses', courseId, 'videos'))
  const batch = writeBatch(db)
  videosSnap.docs.forEach((videoDoc) => {
    batch.delete(videoDoc.ref)
  })
  batch.delete(doc(db, 'courses', courseId))
  await batch.commit()
}

export async function fetchVideoStreamUrl(courseId, videoId) {
  const idToken = await getCurrentIdToken()
  const resp = await fetch(
    `${VIDEO_SERVER_URL}/api/videos/${courseId}/${videoId}/stream-ticket`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    },
  )
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    throw new Error(
      data.error || `Could not authorize video stream (${resp.status})`,
    )
  }
  return data.streamUrl
}

export function startVideoUpload({
  courseId,
  file,
  title,
  notes,
  duration,
  durationSeconds = null,
  nextOrder,
  onProgress,
}) {
  const contentType = inferVideoMimeType(file)
  if (!contentType) {
    return {
      cancel: () => {},
      promise: Promise.reject(
        new Error('Unsupported file type. Select a valid video file.'),
      ),
    }
  }

  const videoRef = doc(collection(db, 'courses', courseId, 'videos'))
  let xhr = null
  let canceled = false

  const promise = (async () => {
    const idToken = await getCurrentIdToken()
    if (canceled) {
      const err = new Error('Video upload was canceled.')
      err.code = 'video-server/canceled'
      throw err
    }

    const uploadResult = await new Promise((resolve, reject) => {
      xhr = new XMLHttpRequest()
      xhr.open(
        'POST',
        `${VIDEO_SERVER_URL}/api/courses/${courseId}/videos/${videoRef.id}/upload`,
      )
      xhr.setRequestHeader('Authorization', `Bearer ${idToken}`)
      xhr.setRequestHeader('Content-Type', contentType)
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'video.mp4'))

      xhr.upload.onprogress = (event) => {
        const totalBytes = event.lengthComputable ? event.total : file.size
        const percent =
          totalBytes > 0
            ? Math.min(100, Math.round((event.loaded / totalBytes) * 100))
            : 0
        onProgress?.({
          percent,
          bytesTransferred: event.loaded,
          totalBytes,
        })
      }

      xhr.onload = () => {
        let data = {}
        try {
          data = JSON.parse(xhr.responseText || '{}')
        } catch {
          // Ignore non-JSON body
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data)
        } else {
          reject(
            new Error(
              data.error || `Video upload failed with HTTP ${xhr.status}.`,
            ),
          )
        }
      }

      xhr.onerror = () => {
        reject(
          new Error(
            `Cannot reach private video server at ${VIDEO_SERVER_URL}. Make sure the video server is running.`,
          ),
        )
      }

      xhr.onabort = () => {
        const err = new Error('Video upload was canceled.')
        err.code = 'video-server/canceled'
        reject(err)
      }

      xhr.send(file)
    })

    try {
      const batch = writeBatch(db)
      batch.set(videoRef, {
        order: nextOrder,
        title,
        notes,
        duration,
        durationSeconds,
        provider: 'private-server',
        storageKey: uploadResult.storageKey,
        fileName: uploadResult.fileName || file.name,
        fileSizeBytes: uploadResult.fileSizeBytes ?? file.size,
        fileSizeMB: Number(
          ((uploadResult.fileSizeBytes ?? file.size) / (1024 * 1024)).toFixed(1),
        ),
        contentType: uploadResult.contentType || contentType,
        uploadedAt: serverTimestamp(),
      })
      batch.update(doc(db, 'courses', courseId), {
        videoCount: increment(1),
        updatedAt: serverTimestamp(),
      })
      await batch.commit()
      return videoRef.id
    } catch (err) {
      await deleteServerResource(
        `/api/courses/${courseId}/videos/${videoRef.id}`,
      ).catch(() => {})
      throw err
    }
  })()

  return {
    cancel: () => {
      canceled = true
      if (xhr) xhr.abort()
    },
    promise,
  }
}

export async function updateCourseVideo(courseId, videoId, updates) {
  await updateDoc(doc(db, 'courses', courseId, 'videos', videoId), {
    ...updates,
    updatedAt: serverTimestamp(),
  })
}

export async function deleteCourseVideo(courseId, video, remainingOrderedVideos) {
  if (video.provider === 'private-server' || video.storageKey) {
    await deleteServerResource(`/api/courses/${courseId}/videos/${video.id}`)
  }

  const batch = writeBatch(db)
  batch.delete(doc(db, 'courses', courseId, 'videos', video.id))

  remainingOrderedVideos.forEach((item, index) => {
    batch.update(doc(db, 'courses', courseId, 'videos', item.id), {
      order: index + 1,
    })
  })

  batch.update(doc(db, 'courses', courseId), {
    videoCount: remainingOrderedVideos.length,
    updatedAt: serverTimestamp(),
  })

  await batch.commit()
}

export async function reorderCourseVideos(courseId, orderedVideos) {
  const batch = writeBatch(db)
  orderedVideos.forEach((video, index) => {
    batch.update(doc(db, 'courses', courseId, 'videos', video.id), {
      order: index + 1,
    })
  })
  batch.update(doc(db, 'courses', courseId), {
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
}

export async function updateStudentStatus(studentId, nextStatus) {
  const batch = writeBatch(db)
  const payload = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  }
  if (nextStatus === STUDENT_STATUS.APPROVED) {
    payload.approvedAt = serverTimestamp()
  } else if (nextStatus === STUDENT_STATUS.PENDING) {
    payload.approvedAt = null
  }
  batch.update(doc(db, 'students', studentId), payload)

  if (nextStatus === STUDENT_STATUS.REVOKED) {
    batch.delete(doc(db, 'studentSessions', studentId))
  }
  await batch.commit()
}

export async function forceSignOutStudent(studentId) {
  await deleteDoc(doc(db, 'studentSessions', studentId))
}

export async function createStudentRecord({ name, email, status = STUDENT_STATUS.PENDING }) {
  const studentRef = doc(collection(db, 'students'))
  const batch = writeBatch(db)
  batch.set(studentRef, {
    name,
    email,
    status,
    requestedAt: serverTimestamp(),
    approvedAt: status === STUDENT_STATUS.APPROVED ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
  return studentRef.id
}

export async function seedStarterCourses() {
  const existing = await getDocs(collection(db, 'courses'))
  if (!existing.empty) return false

  const batch = writeBatch(db)
  const starters = [
    {
      title: 'Full-Stack React & Firebase Mastery',
      format: COURSE_FORMATS.LONG_FORM,
      description:
        'Comprehensive long-form recorded series covering architecture, Firestore modeling, and private video streaming.',
      status: 'draft',
    },
    {
      title: 'Firebase Security & Auth Essentials',
      format: COURSE_FORMATS.SHORT_FORM,
      description:
        'Focused short-form lessons explaining one-time student validation and role-based security rules.',
      status: 'draft',
    },
  ]

  starters.forEach((course) => {
    const refDoc = doc(collection(db, 'courses'))
    batch.set(refDoc, {
      ...course,
      videoCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })

  await batch.commit()
  return true
}
