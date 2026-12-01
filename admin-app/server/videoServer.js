import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const PORT = Number(process.env.VIDEO_SERVER_PORT || 4000)
const HOST = process.env.VIDEO_SERVER_HOST || '127.0.0.1'
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'course-de728'
const FIREBASE_API_KEY =
  process.env.FIREBASE_API_KEY || 'AIzaSyCkFjMGssr5O3DW3_Ei1phGJaW_1rpjPTk'

const MEDIA_ROOT = path.resolve(__dirname, 'media-storage')
const SECRET_FILE = path.resolve(__dirname, '.stream-secret')
const TICKET_TTL_MS = 30 * 60 * 1000 // 30 minutes
const LIVE_RECHECK_MS = 10 * 1000 // Re-verify active session & approval every 10s during playback
const VPN_CACHE_MS = 60 * 1000 // Cache IP VPN reputation for 60s
const MAX_RANGE_CHUNK_BYTES = 1024 * 1024 // 1 MB per 206 chunk so tunnel/mobile playback stays responsive
const PROXYCHECK_API_KEY = process.env.PROXYCHECK_API_KEY || ''

const EXTRA_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const MIME_BY_EXT = {
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  ogv: 'video/ogg',
  '3gp': 'video/3gpp',
}

fs.mkdirSync(MEDIA_ROOT, { recursive: true })

function loadOrCreateStreamSecret() {
  if (process.env.STREAM_SECRET) return process.env.STREAM_SECRET
  try {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim()
    if (existing.length >= 32) return existing
  } catch {
    // Secret file doesn't exist yet
  }
  const generated = crypto.randomBytes(32).toString('hex')
  fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 })
  return generated
}

const STREAM_SECRET = loadOrCreateStreamSecret()
const tokenCache = new Map()
const streamAuthCache = new Map()
const vpnCache = new Map()

function isValidId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
}

function sanitizeFileName(name) {
  const base = path.basename(String(name || 'video.mp4'))
  const clean = base.replace(/[^a-zA-Z0-9._-]/g, '_')
  return clean && !clean.startsWith('.') ? clean : 'video.mp4'
}

function inferMimeType(fileName, headerType) {
  if (headerType && headerType.startsWith('video/')) {
    return headerType.split(';')[0].trim()
  }
  const ext = fileName.split('.').pop()?.toLowerCase() || ''
  return MIME_BY_EXT[ext] || ''
}

function resolveSafePath(...segments) {
  const target = path.resolve(MEDIA_ROOT, ...segments)
  if (!target.startsWith(MEDIA_ROOT + path.sep) && target !== MEDIA_ROOT) {
    throw new Error('Unsafe path')
  }
  return target
}

function getCorsHeaders(req) {
  const origin = req.headers.origin
  const isLocalOrigin =
    typeof origin === 'string' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  const isVercelOrigin =
    typeof origin === 'string' &&
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)
  const isAllowed =
    isLocalOrigin || isVercelOrigin || (origin && EXTRA_ORIGINS.includes(origin))

  const headers = {
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, X-File-Name, X-Session-Id, X-Device-Id, Range',
    'Access-Control-Expose-Headers':
      'Content-Range, Accept-Ranges, Content-Length',
    Vary: 'Origin',
  }
  if (isAllowed) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

function sendJson(req, res, statusCode, payload) {
  if (statusCode >= 400) {
    console.warn(
      `[video-server] ${req.method} ${req.url?.split('?')[0]} -> ${statusCode}: ${payload?.error || payload?.code || 'error'}`,
    )
  }
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    ...getCorsHeaders(req),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function extractBearerToken(req) {
  const header = req.headers.authorization || ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : ''
}

async function verifyFirebaseIdToken(idToken) {
  if (!idToken) return null

  const cacheKey = crypto.createHash('sha256').update(idToken).digest('hex')
  const cached = tokenCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user
  }

  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    },
  )

  if (!resp.ok) return null
  const data = await resp.json()
  const userRecord = data?.users?.[0]
  if (!userRecord?.localId) return null

  const user = {
    uid: userRecord.localId,
    email: userRecord.email || '',
  }
  tokenCache.set(cacheKey, { user, expiresAt: Date.now() + 30_000 })
  return user
}

async function fetchFirestoreDoc(docPath, idToken) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/(default)/documents/${docPath}`
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  })
  if (resp.status === 404) return null
  if (!resp.ok) {
    throw new Error(`Firestore check failed (${resp.status})`)
  }
  return resp.json()
}

async function checkIsAdmin(uid, idToken) {
  const adminDoc = await fetchFirestoreDoc(`admins/${uid}`, idToken)
  return adminDoc?.fields?.isAdmin?.booleanValue === true
}

function extractClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip']
  const xff = req.headers['x-forwarded-for']
  let raw =
    (typeof cfIp === 'string' && cfIp.trim()) ||
    (typeof xff === 'string' && xff.split(',')[0].trim()) ||
    req.socket?.remoteAddress ||
    ''
  if (raw.startsWith('::ffff:')) {
    raw = raw.slice(7)
  }
  return raw
}

function isPrivateOrLoopbackIp(ip) {
  if (!ip) return true
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true
  if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80')) return true
  return false
}

async function checkVpnStatus(req) {
  const clientIp = extractClientIp(req)
  const isLocal = isPrivateOrLoopbackIp(clientIp)
  const cacheKey = isLocal ? 'local-outbound' : clientIp

  const cached = vpnCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result
  }

  let result = { blocked: false, ip: clientIp, isp: '', reason: '' }

  try {
    if (!isLocal && PROXYCHECK_API_KEY) {
      const resp = await fetch(
        `https://proxycheck.io/v2/${encodeURIComponent(clientIp)}?key=${encodeURIComponent(PROXYCHECK_API_KEY)}&vpn=1&asn=1`,
        { signal: AbortSignal.timeout(4000) },
      )
      if (resp.ok) {
        const data = await resp.json()
        const entry = data?.[clientIp]
        if (entry && entry.proxy === 'yes') {
          result = {
            blocked: true,
            ip: clientIp,
            isp: entry.provider || entry.organisation || '',
            reason:
              'VPN or proxy connection detected. Please disconnect your VPN/proxy to access courses.',
          }
        }
      }
    } else {
      const targetPath = isLocal ? '' : encodeURIComponent(clientIp)
      const resp = await fetch(
        `http://ip-api.com/json/${targetPath}?fields=status,proxy,hosting,isp,org,query`,
        { signal: AbortSignal.timeout(4000) },
      )
      if (resp.ok) {
        const data = await resp.json()
        if (data?.status === 'success') {
          const flagged = Boolean(data.proxy)
          if (flagged || data.hosting) {
            console.log(
              `[video-server] ip-check ip=${data.query || clientIp} proxy=${Boolean(data.proxy)} hosting=${Boolean(data.hosting)} isp="${data.isp || data.org || ''}"`,
            )
          }
          result = {
            blocked: flagged,
            ip: data.query || clientIp,
            isp: data.isp || data.org || '',
            reason: flagged
              ? 'VPN or proxy connection detected. Please disconnect your VPN to continue.'
              : '',
          }
        }
      }
    }
  } catch {
    // Do not break playback if external IP reputation service temporarily times out
  }

  vpnCache.set(cacheKey, { result, expiresAt: Date.now() + VPN_CACHE_MS })
  return result
}

async function canStreamCourseVideo(uid, idToken, courseId, reqSessionId, reqDeviceId) {
  if (await checkIsAdmin(uid, idToken)) {
    return { allowed: true, role: 'admin', sessionId: 'admin', reason: '' }
  }

  if (!reqSessionId || typeof reqSessionId !== 'string' || reqSessionId.length < 16) {
    return {
      allowed: false,
      role: 'student',
      sessionId: '',
      reason: 'Missing active device session ID.',
    }
  }

  if (!reqDeviceId || typeof reqDeviceId !== 'string' || reqDeviceId.length < 16) {
    return {
      allowed: false,
      role: 'student',
      sessionId: '',
      reason: 'Missing registered device ID.',
    }
  }

  const [studentDoc, courseDoc, sessionDoc] = await Promise.all([
    fetchFirestoreDoc(`students/${uid}`, idToken),
    fetchFirestoreDoc(`courses/${courseId}`, idToken),
    fetchFirestoreDoc(`studentSessions/${uid}`, idToken).catch((err) => {
      throw new Error(
        `Unable to verify device session in Firestore (${err.message}). Make sure the latest firestore.rules with studentSessions is published.`,
      )
    }),
  ])

  const isApproved = studentDoc?.fields?.status?.stringValue === 'approved'
  if (!isApproved) {
    return {
      allowed: false,
      role: 'student',
      sessionId: reqSessionId,
      reason: 'Account is pending approval or has been revoked.',
    }
  }

  const isPublished = courseDoc?.fields?.status?.stringValue === 'published'
  if (!isPublished) {
    return {
      allowed: false,
      role: 'student',
      sessionId: reqSessionId,
      reason: 'This course is not published.',
    }
  }

  const activeSessionId = sessionDoc?.fields?.sessionId?.stringValue || ''
  const boundDeviceId = sessionDoc?.fields?.deviceId?.stringValue || ''
  if (!boundDeviceId || boundDeviceId !== reqDeviceId) {
    return {
      allowed: false,
      role: 'student',
      sessionId: reqSessionId,
      reason:
        'This account is locked to another device. Ask your admin to reset the device lock.',
    }
  }

  if (!activeSessionId || activeSessionId !== reqSessionId) {
    return {
      allowed: false,
      role: 'student',
      sessionId: reqSessionId,
      reason: 'Device session is invalid or was reset by the admin.',
    }
  }

  return { allowed: true, role: 'student', sessionId: reqSessionId, reason: '' }
}

function signStreamTicket(courseId, videoId, uid, sessionId, exp) {
  return crypto
    .createHmac('sha256', STREAM_SECRET)
    .update(`${courseId}:${videoId}:${uid}:${sessionId}:${exp}`)
    .digest('hex')
}

function verifyStreamTicket(courseId, videoId, uid, sessionId, ticket, expStr) {
  const exp = Number(expStr)
  if (!uid || !sessionId || !Number.isFinite(exp) || exp <= Date.now()) {
    return false
  }
  if (typeof ticket !== 'string' || !/^[a-f0-9]{64}$/i.test(ticket)) {
    return false
  }
  const expected = signStreamTicket(courseId, videoId, uid, sessionId, exp)
  return crypto.timingSafeEqual(
    Buffer.from(ticket, 'hex'),
    Buffer.from(expected, 'hex'),
  )
}

function findVideoFile(courseId, videoId) {
  const dir = resolveSafePath(courseId, videoId)
  if (!fs.existsSync(dir)) return null
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const fileEntry = entries.find(
    (entry) => entry.isFile() && !entry.name.endsWith('.part'),
  )
  if (!fileEntry) return null
  return {
    filePath: resolveSafePath(courseId, videoId, fileEntry.name),
    fileName: fileEntry.name,
  }
}

async function handleUpload(req, res, courseId, videoId) {
  const idToken = extractBearerToken(req)
  const user = await verifyFirebaseIdToken(idToken)
  if (!user) {
    return sendJson(req, res, 401, { error: 'Missing or invalid Firebase auth token.' })
  }

  let isAdmin = false
  try {
    isAdmin = await checkIsAdmin(user.uid, idToken)
  } catch (err) {
    return sendJson(req, res, 403, { error: err.message })
  }
  if (!isAdmin) {
    return sendJson(req, res, 403, { error: 'Only approved admins can upload videos.' })
  }

  const rawName = req.headers['x-file-name'] || 'video.mp4'
  const safeName = sanitizeFileName(decodeURIComponent(String(rawName)))
  const contentType = inferMimeType(safeName, req.headers['content-type'])
  if (!contentType) {
    return sendJson(req, res, 400, {
      error: 'Unsupported file type. Upload a valid video file.',
    })
  }

  const targetDir = resolveSafePath(courseId, videoId)
  fs.mkdirSync(targetDir, { recursive: true })
  const finalPath = resolveSafePath(courseId, videoId, safeName)
  const partPath = `${finalPath}.part`

  const writeStream = fs.createWriteStream(partPath)
  let totalBytes = 0
  let finished = false

  function cleanupPart() {
    fs.rmSync(partPath, { force: true })
  }

  req.on('data', (chunk) => {
    totalBytes += chunk.length
  })

  req.on('aborted', () => {
    if (!finished) {
      writeStream.destroy()
      cleanupPart()
    }
  })

  writeStream.on('error', (err) => {
    if (!finished) {
      finished = true
      cleanupPart()
      sendJson(req, res, 500, { error: `Disk write error: ${err.message}` })
    }
  })

  writeStream.on('finish', () => {
    if (finished) return
    finished = true
    try {
      fs.renameSync(partPath, finalPath)
      sendJson(req, res, 201, {
        storageKey: `${courseId}/${videoId}/${safeName}`,
        fileName: safeName,
        fileSizeBytes: totalBytes,
        contentType,
      })
    } catch (err) {
      cleanupPart()
      sendJson(req, res, 500, { error: `Failed to finalize file: ${err.message}` })
    }
  })

  req.pipe(writeStream)
}

async function handleStreamTicket(req, res, courseId, videoId) {
  const idToken = extractBearerToken(req)
  const user = await verifyFirebaseIdToken(idToken)
  if (!user) {
    return sendJson(req, res, 401, { error: 'Sign in required to stream course videos.' })
  }

  const reqSessionId = String(req.headers['x-session-id'] || '').trim()
  const reqDeviceId = String(req.headers['x-device-id'] || '').trim()
  let authCheck
  try {
    authCheck = await canStreamCourseVideo(
      user.uid,
      idToken,
      courseId,
      reqSessionId,
      reqDeviceId,
    )
  } catch (err) {
    return sendJson(req, res, 403, { error: err.message })
  }

  if (!authCheck.allowed) {
    return sendJson(req, res, 403, {
      error: authCheck.reason || 'Access denied.',
    })
  }

  if (authCheck.role !== 'admin') {
    const vpnCheck = await checkVpnStatus(req)
    if (vpnCheck.blocked) {
      return sendJson(req, res, 403, {
        code: 'VPN_BLOCKED',
        error: vpnCheck.reason,
      })
    }
  }

  const found = findVideoFile(courseId, videoId)
  if (!found) {
    return sendJson(req, res, 404, { error: 'Video file not found on server.' })
  }

  const cacheKey = `${user.uid}:${courseId}:${authCheck.sessionId}`
  streamAuthCache.set(cacheKey, {
    idToken,
    deviceId: reqDeviceId,
    role: authCheck.role,
    verifiedAt: Date.now(),
  })

  const exp = Date.now() + TICKET_TTL_MS
  const ticket = signStreamTicket(
    courseId,
    videoId,
    user.uid,
    authCheck.sessionId,
    exp,
  )
  const hostHeader = req.headers.host || `${HOST}:${PORT}`
  const isLocalHost =
    hostHeader.startsWith('127.0.0.1') || hostHeader.startsWith('localhost')
  const protocol =
    req.headers['x-forwarded-proto'] ||
    (String(req.headers['cf-visitor'] || '').includes('https') || !isLocalHost
      ? 'https'
      : 'http')
  const params = new URLSearchParams({
    uid: user.uid,
    sid: authCheck.sessionId,
    exp: String(exp),
    ticket,
  })
  const streamUrl = `${protocol}://${hostHeader}/api/videos/${courseId}/${videoId}/stream?${params.toString()}`

  return sendJson(req, res, 200, { streamUrl, expiresAt: exp })
}

async function handleStreamVideo(req, res, courseId, videoId, urlObj) {
  const uid = urlObj.searchParams.get('uid') || ''
  const sid = urlObj.searchParams.get('sid') || ''
  const ticket = urlObj.searchParams.get('ticket') || ''
  const exp = urlObj.searchParams.get('exp') || ''

  if (!verifyStreamTicket(courseId, videoId, uid, sid, ticket, exp)) {
    return sendJson(req, res, 403, {
      error: 'Invalid or expired video stream ticket.',
    })
  }

  if (sid !== 'admin') {
    const cacheKey = `${uid}:${courseId}:${sid}`
    const cached = streamAuthCache.get(cacheKey)
    if (!cached) {
      return sendJson(req, res, 403, { error: 'Stream session not active.' })
    }
    if (Date.now() - cached.verifiedAt > LIVE_RECHECK_MS) {
      try {
        const recheck = await canStreamCourseVideo(
          uid,
          cached.idToken,
          courseId,
          sid,
          cached.deviceId,
        )
        if (!recheck.allowed) {
          streamAuthCache.delete(cacheKey)
          return sendJson(req, res, 403, {
            error: recheck.reason || 'Stream session revoked.',
          })
        }
        const vpnCheck = await checkVpnStatus(req)
        if (vpnCheck.blocked) {
          streamAuthCache.delete(cacheKey)
          return sendJson(req, res, 403, {
            code: 'VPN_BLOCKED',
            error: vpnCheck.reason,
          })
        }
        cached.verifiedAt = Date.now()
      } catch {
        // Ignore transient token expiry during active ticket; next ticket request refreshes token
      }
    }
  }

  const found = findVideoFile(courseId, videoId)
  if (!found) {
    return sendJson(req, res, 404, { error: 'Video file not found on server.' })
  }

  const stat = fs.statSync(found.filePath)
  const fileSize = stat.size
  const contentType = inferMimeType(found.fileName, '') || 'video/mp4'
  const rangeHeader = req.headers.range

  const baseHeaders = {
    ...getCorsHeaders(req),
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  }

  if (!rangeHeader) {
    console.log(`[video-server] STREAM 200 uid=${uid} sid=${sid} file=${found.fileName}`)
    res.writeHead(200, {
      ...baseHeaders,
      'Content-Length': fileSize,
    })
    if (req.method === 'HEAD') return res.end()
    const stream = fs.createReadStream(found.filePath)
    res.on('close', () => stream.destroy())
    stream.pipe(res)
    return
  }

  const match = rangeHeader.match(/bytes=(\d*)-(\d*)/)
  if (!match) {
    res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${fileSize}` })
    return res.end()
  }

  const start = match[1] ? Number(match[1]) : 0
  const requestedEnd = match[2]
    ? Math.min(Number(match[2]), fileSize - 1)
    : fileSize - 1
  const end = Math.min(requestedEnd, start + MAX_RANGE_CHUNK_BYTES - 1)

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
    res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${fileSize}` })
    return res.end()
  }

  const chunkSize = end - start + 1
  console.log(
    `[video-server] STREAM 206 uid=${uid} sid=${sid} bytes=${start}-${end}/${fileSize}`,
  )
  res.writeHead(206, {
    ...baseHeaders,
    'Content-Range': `bytes ${start}-${end}/${fileSize}`,
    'Content-Length': chunkSize,
  })
  if (req.method === 'HEAD') return res.end()
  const stream = fs.createReadStream(found.filePath, { start, end })
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

async function handleDeletePath(req, res, segments) {
  const idToken = extractBearerToken(req)
  const user = await verifyFirebaseIdToken(idToken)
  if (!user) {
    return sendJson(req, res, 401, { error: 'Missing or invalid Firebase auth token.' })
  }

  let isAdmin = false
  try {
    isAdmin = await checkIsAdmin(user.uid, idToken)
  } catch (err) {
    return sendJson(req, res, 403, { error: err.message })
  }
  if (!isAdmin) {
    return sendJson(req, res, 403, { error: 'Admin access required.' })
  }

  const target = resolveSafePath(...segments)
  fs.rmSync(target, { recursive: true, force: true })
  return sendJson(req, res, 200, { deleted: true })
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, getCorsHeaders(req))
    return res.end()
  }

  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  const pathname = urlObj.pathname

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(req, res, 200, {
        ok: true,
        service: 'courseflow-video-server',
        projectId: FIREBASE_PROJECT_ID,
      })
    }

    if (req.method === 'GET' && pathname === '/api/security/network-check') {
      const vpnCheck = await checkVpnStatus(req)
      if (vpnCheck.blocked) {
        return sendJson(req, res, 403, {
          allowed: false,
          code: 'VPN_BLOCKED',
          error: vpnCheck.reason,
          ip: vpnCheck.ip,
        })
      }
      return sendJson(req, res, 200, {
        allowed: true,
        ip: vpnCheck.ip,
      })
    }

    const uploadMatch = pathname.match(
      /^\/api\/courses\/([^/]+)\/videos\/([^/]+)\/upload$/,
    )
    if (req.method === 'POST' && uploadMatch) {
      const [, courseId, videoId] = uploadMatch
      if (!isValidId(courseId) || !isValidId(videoId)) {
        return sendJson(req, res, 400, { error: 'Invalid courseId or videoId.' })
      }
      return await handleUpload(req, res, courseId, videoId)
    }

    const ticketMatch = pathname.match(
      /^\/api\/videos\/([^/]+)\/([^/]+)\/stream-ticket$/,
    )
    if (req.method === 'POST' && ticketMatch) {
      const [, courseId, videoId] = ticketMatch
      if (!isValidId(courseId) || !isValidId(videoId)) {
        return sendJson(req, res, 400, { error: 'Invalid courseId or videoId.' })
      }
      return await handleStreamTicket(req, res, courseId, videoId)
    }

    const streamMatch = pathname.match(
      /^\/api\/videos\/([^/]+)\/([^/]+)\/stream$/,
    )
    if ((req.method === 'GET' || req.method === 'HEAD') && streamMatch) {
      const [, courseId, videoId] = streamMatch
      if (!isValidId(courseId) || !isValidId(videoId)) {
        return sendJson(req, res, 400, { error: 'Invalid courseId or videoId.' })
      }
      return await handleStreamVideo(req, res, courseId, videoId, urlObj)
    }

    const deleteVideoMatch = pathname.match(
      /^\/api\/courses\/([^/]+)\/videos\/([^/]+)$/,
    )
    if (req.method === 'DELETE' && deleteVideoMatch) {
      const [, courseId, videoId] = deleteVideoMatch
      if (!isValidId(courseId) || !isValidId(videoId)) {
        return sendJson(req, res, 400, { error: 'Invalid courseId or videoId.' })
      }
      return await handleDeletePath(req, res, [courseId, videoId])
    }

    const deleteCourseMatch = pathname.match(/^\/api\/courses\/([^/]+)$/)
    if (req.method === 'DELETE' && deleteCourseMatch) {
      const [, courseId] = deleteCourseMatch
      if (!isValidId(courseId)) {
        return sendJson(req, res, 400, { error: 'Invalid courseId.' })
      }
      return await handleDeletePath(req, res, [courseId])
    }

    return sendJson(req, res, 404, { error: 'Not found.' })
  } catch (err) {
    return sendJson(req, res, 500, {
      error: err?.message || 'Internal video server error.',
    })
  }
})

// Disable per-request upload timeout so multi-hour/multi-GB recordings never drop mid-upload
server.requestTimeout = 0

server.listen(PORT, HOST, () => {
  console.log(
    `CourseFlow Private Video Server listening at http://${HOST}:${PORT} (storage: ${MEDIA_ROOT})`,
  )
})
