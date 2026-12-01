import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore'
import { auth, db } from '../firebase/config'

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

const DEVICE_ID_KEY = 'learnhub_device_id'
const SESSION_ID_KEY = 'learnhub_session_id'

function generateRandomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

export function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY)
    if (!id) {
      id = generateRandomId()
      localStorage.setItem(DEVICE_ID_KEY, id)
    }
    return id
  } catch {
    return generateRandomId()
  }
}

export function getLocalSessionId() {
  try {
    return localStorage.getItem(SESSION_ID_KEY) || ''
  } catch {
    return ''
  }
}

function rotateLocalSessionId() {
  const next = generateRandomId()
  try {
    localStorage.setItem(SESSION_ID_KEY, next)
  } catch {
    // Ignore storage errors
  }
  return next
}

function clearLocalSessionId() {
  try {
    localStorage.removeItem(SESSION_ID_KEY)
  } catch {
    // Ignore storage errors
  }
}

function getDeviceLabel() {
  const ua = navigator.userAgent || ''
  let browser = 'Browser'
  if (ua.includes('Edg/')) browser = 'Edge'
  else if (ua.includes('Chrome/')) browser = 'Chrome'
  else if (ua.includes('Firefox/')) browser = 'Firefox'
  else if (ua.includes('Safari/')) browser = 'Safari'

  let os = 'Device'
  if (ua.includes('Windows')) os = 'Windows'
  else if (ua.includes('Android')) os = 'Android'
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS'
  else if (ua.includes('Mac OS')) os = 'macOS'
  else if (ua.includes('Linux')) os = 'Linux'

  return `${browser} · ${os}`
}

export async function checkNetworkVpnStatus() {
  try {
    const resp = await fetch(`${VIDEO_SERVER_URL}/api/security/network-check`, {
      cache: 'no-store',
    })
    const data = await resp.json().catch(() => ({}))
    if (resp.status === 403 && data?.code === 'VPN_BLOCKED') {
      return {
        allowed: false,
        reason:
          data.error ||
          'VPN or proxy detected. Disconnect your VPN to access LearnHub.',
      }
    }
    return { allowed: true, reason: '' }
  } catch {
    return { allowed: true, reason: '' }
  }
}

async function claimDeviceSession(uid) {
  const deviceId = getOrCreateDeviceId()
  const sessionRef = doc(db, 'studentSessions', uid)
  const existing = await getDoc(sessionRef)

  if (existing.exists()) {
    const boundDeviceId = existing.data()?.deviceId || ''
    if (boundDeviceId && boundDeviceId !== deviceId) {
      const boundLabel = existing.data()?.deviceLabel || 'another device'
      await signOut(auth).catch(() => {})
      clearLocalSessionId()
      const err = new Error(
        `This account is permanently locked to ${boundLabel}. Only one device is allowed per student. Ask your admin to reset the device lock if you changed devices.`,
      )
      err.code = 'auth/device-locked'
      throw err
    }
  }

  const sessionId = rotateLocalSessionId()
  await setDoc(sessionRef, {
    sessionId,
    deviceId,
    deviceLabel: getDeviceLabel(),
    updatedAt: serverTimestamp(),
  })
  return sessionId
}

export function getFriendlyError(error) {
  const code = error?.code || ''
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid student email or password.'
    case 'auth/email-already-in-use':
      return 'An account with this email is already registered. Please sign in instead.'
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.'
    case 'auth/invalid-email':
      return 'Please enter a valid email address.'
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.'
    case 'permission-denied':
      return 'Access is restricted. Ensure your account is approved and updated firestore.rules are published.'
    default:
      return error?.message || 'An unexpected error occurred.'
  }
}

async function createPendingStudentProfile(user, explicitName) {
  const fallbackName =
    explicitName?.trim() ||
    user.displayName ||
    user.email?.split('@')[0] ||
    'Student'

  await setDoc(doc(db, 'students', user.uid), {
    name: fallbackName,
    email: user.email || '',
    status: STUDENT_STATUS.PENDING,
    requestedAt: serverTimestamp(),
    approvedAt: null,
    updatedAt: serverTimestamp(),
  })
}

export function subscribeToStudentAuth(callback) {
  let unsubscribeStudentDoc = null
  let unsubscribeSessionDoc = null

  function cleanupDocListeners() {
    if (unsubscribeStudentDoc) {
      unsubscribeStudentDoc()
      unsubscribeStudentDoc = null
    }
    if (unsubscribeSessionDoc) {
      unsubscribeSessionDoc()
      unsubscribeSessionDoc = null
    }
  }

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    cleanupDocListeners()

    if (!user) {
      callback({ user: null, profile: null, error: null, kickedReason: '' })
      return
    }

    let latestProfile = null
    let profileLoaded = false
    let sessionSeen = false
    let rejecting = false

    const studentRef = doc(db, 'students', user.uid)
    unsubscribeStudentDoc = onSnapshot(
      studentRef,
      async (snapshot) => {
        if (!snapshot.exists()) {
          try {
            await createPendingStudentProfile(user)
          } catch (err) {
            callback({ user, profile: null, error: err, kickedReason: '' })
          }
          return
        }
        profileLoaded = true
        latestProfile = { id: snapshot.id, ...snapshot.data() }
        callback({
          user,
          profile: latestProfile,
          error: null,
          kickedReason: '',
        })
      },
      (err) => {
        callback({ user, profile: null, error: err, kickedReason: '' })
      },
    )

    const sessionRef = doc(db, 'studentSessions', user.uid)
    unsubscribeSessionDoc = onSnapshot(
      sessionRef,
      async (snapshot) => {
        if (rejecting) return
        const localDeviceId = getOrCreateDeviceId()
        const localSid = getLocalSessionId()

        if (!snapshot.exists()) {
          if (sessionSeen) {
            // Admin reset device lock or revoked student
            rejecting = true
            clearLocalSessionId()
            await signOut(auth).catch(() => {})
            callback({
              user: null,
              profile: null,
              error: null,
              kickedReason:
                'Your device session was reset by the administrator. Please sign in again.',
            })
            return
          }
          try {
            sessionSeen = true
            await claimDeviceSession(user.uid)
          } catch (err) {
            if (err?.code === 'auth/device-locked') {
              rejecting = true
              callback({
                user: null,
                profile: null,
                error: null,
                kickedReason: err.message,
              })
            } else if (profileLoaded) {
              callback({ user, profile: latestProfile, error: err, kickedReason: '' })
            }
          }
          return
        }

        sessionSeen = true
        const data = snapshot.data()
        const remoteDeviceId = data?.deviceId || ''
        const remoteSid = data?.sessionId || ''

        if (remoteDeviceId && remoteDeviceId !== localDeviceId) {
          rejecting = true
          clearLocalSessionId()
          await signOut(auth).catch(() => {})
          callback({
            user: null,
            profile: null,
            error: null,
            kickedReason: `This account is permanently locked to ${data?.deviceLabel || 'another device'}. Only one device is allowed per student.`,
          })
          return
        }

        if (!localSid || (remoteSid && remoteSid !== localSid)) {
          try {
            await claimDeviceSession(user.uid)
          } catch {
            // Surface errors on auth listener if rules aren't deployed
          }
        }
      },
      (err) => {
        if (profileLoaded) {
          callback({ user, profile: latestProfile, error: err, kickedReason: '' })
        }
      },
    )
  })

  return () => {
    cleanupDocListeners()
    unsubscribeAuth()
  }
}

export async function signInStudent(email, password) {
  const vpnCheck = await checkNetworkVpnStatus()
  if (!vpnCheck.allowed) {
    const err = new Error(vpnCheck.reason)
    err.code = 'VPN_BLOCKED'
    throw err
  }
  const credential = await signInWithEmailAndPassword(auth, email, password)
  await claimDeviceSession(credential.user.uid)
  return credential
}

export async function registerStudent({ name, email, password }) {
  const vpnCheck = await checkNetworkVpnStatus()
  if (!vpnCheck.allowed) {
    const err = new Error(vpnCheck.reason)
    err.code = 'VPN_BLOCKED'
    throw err
  }
  const credential = await createUserWithEmailAndPassword(auth, email, password)
  if (name?.trim()) {
    await updateProfile(credential.user, { displayName: name.trim() }).catch(
      () => {},
    )
  }
  await createPendingStudentProfile(credential.user, name)
  await claimDeviceSession(credential.user.uid)
  return credential
}

export function signOutStudent() {
  // Intentionally keep studentSessions/{uid} in Firestore so the device lock persists
  // until an Admin explicitly resets it.
  clearLocalSessionId()
  return signOut(auth)
}

function getTimeMillis(ts) {
  if (!ts) return 0
  if (typeof ts.toMillis === 'function') return ts.toMillis()
  const ms = new Date(ts).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

export function subscribeToPublishedCourses(onData, onError) {
  const q = query(
    collection(db, 'courses'),
    where('status', '==', 'published'),
  )
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .sort((a, b) => getTimeMillis(b.createdAt) - getTimeMillis(a.createdAt))
      onData(list)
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
      onData(snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })))
    },
    onError,
  )
}

export async function fetchProtectedStreamUrl(courseId, videoId) {
  const user = auth.currentUser
  if (!user) {
    throw new Error('Please sign in to watch videos.')
  }
  const sessionId = getLocalSessionId()
  const deviceId = getOrCreateDeviceId()
  if (!sessionId || !deviceId) {
    throw new Error('No active device session. Please sign in again.')
  }

  const idToken = await user.getIdToken()
  const resp = await fetch(
    `${VIDEO_SERVER_URL}/api/videos/${courseId}/${videoId}/stream-ticket`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'X-Session-Id': sessionId,
        'X-Device-Id': deviceId,
      },
    },
  )
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    const err = new Error(
      data.error || `Unable to load video stream (HTTP ${resp.status}).`,
    )
    if (data?.code) err.code = data.code
    throw err
  }
  return data.streamUrl
}
