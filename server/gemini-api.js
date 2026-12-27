import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions'
const MAX_BODY_BYTES = 24000
const MAX_SPEECH_CHARACTERS = 3000
const languages = new Map([
  ['hi', 'Hindi'],
  ['en', 'English'],
  ['bn', 'Bengali'],
  ['gu', 'Gujarati'],
  ['kn', 'Kannada'],
  ['ml', 'Malayalam'],
  ['mr', 'Marathi'],
  ['or', 'Odia'],
  ['pa', 'Punjabi'],
  ['ta', 'Tamil'],
  ['te', 'Telugu'],
])
const storyGenres = new Set(['adventure', 'fantasy', 'mystery', 'science-fiction', 'bedtime', 'comedy'])
const ttsVoices = new Set(['Kore', 'Puck', 'Charon', 'Aoede', 'Fenrir', 'Leda', 'Zephyr', 'Orus'])
const ttsAccents = new Set([
  'Natural',
  'North Indian Hindi',
  'Mumbai Hindi',
  'Bhojpuri-influenced Hindi',
  'Indian English',
  'British English',
  'American English',
  'Australian English',
])

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

let limiterDate = ''
let totalDailyRequests = 0
const requestsByIp = new Map()
const studyJobs = new Map()
let supabaseAuthClient
let supabaseAuthFingerprint = ''

function positiveLimit(name, fallback) {
  const value = Number.parseInt(process.env[name] || '', 10)
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, 100000) : fallback
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(body))
}

async function readJsonBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
    throw new ApiError(415, 'Send this request as application/json.')
  }
  if (Number(request.headers['content-length'] || 0) > MAX_BODY_BYTES) {
    throw new ApiError(413, 'This request is too large.')
  }

  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      request.resume()
      throw new ApiError(413, 'This request is too large.')
    }
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Expected an object.')
    }
    return body
  } catch {
    throw new ApiError(400, 'The request body must be valid JSON.')
  }
}

function requiredString(body, key, maxLength) {
  const value = body[key]
  if (typeof value !== 'string' || !value.trim()) {
    throw new ApiError(400, `${key} is required.`)
  }
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw new ApiError(400, `${key} must be at most ${maxLength} characters.`)
  return trimmed
}

export function normalizeYouTubeVideoUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new ApiError(400, 'Enter a complete public YouTube video URL.')
  }
  const hosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'])
  if (!hosts.has(url.hostname.toLowerCase()) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new ApiError(400, 'Study mode accepts public YouTube video links only.')
  }

  let videoId = ''
  if (url.hostname.toLowerCase().endsWith('youtu.be')) {
    videoId = url.pathname.split('/').filter(Boolean)[0] || ''
  } else if (url.pathname === '/watch') {
    videoId = url.searchParams.get('v') || ''
  } else {
    videoId = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] || ''
  }
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new ApiError(400, 'That does not look like a valid YouTube video link.')
  }
  return `https://www.youtube.com/watch?v=${videoId}`
}

function clientIp(request) {
  return String(request.headers['cf-connecting-ip'] || request.socket.remoteAddress || 'unknown').slice(0, 80)
}

function enforceRateLimit(request) {
  const today = new Date().toISOString().slice(0, 10)
  if (limiterDate !== today) {
    limiterDate = today
    totalDailyRequests = 0
    requestsByIp.clear()
  }

  const ip = clientIp(request)
  const now = Date.now()
  let usage = requestsByIp.get(ip)
  if (!usage || usage.date !== today) usage = { date: today, daily: 0, minute: 0, minuteStartedAt: now }
  if (now - usage.minuteStartedAt >= 60000) {
    usage.minute = 0
    usage.minuteStartedAt = now
  }

  const ipDayLimit = positiveLimit('GEMINI_PER_IP_DAILY_LIMIT', 15)
  const ipMinuteLimit = positiveLimit('GEMINI_PER_IP_MINUTE_LIMIT', 6)
  const globalDayLimit = positiveLimit('GEMINI_DAILY_REQUEST_LIMIT', 100)
  if (usage.minute >= ipMinuteLimit) throw new ApiError(429, 'Too many requests. Wait a minute and try again.')
  if (usage.daily >= ipDayLimit) throw new ApiError(429, 'This network has reached its daily AI request limit.')
  if (totalDailyRequests >= globalDayLimit) throw new ApiError(429, 'The site has reached its daily AI request limit. Try again tomorrow.')

  usage.minute += 1
  usage.daily += 1
  requestsByIp.set(ip, usage)
  totalDailyRequests += 1
  if (requestsByIp.size > 10000) {
    for (const [knownIp, knownUsage] of requestsByIp) {
      if (now - knownUsage.minuteStartedAt > 86400000) requestsByIp.delete(knownIp)
    }
  }
}

function configuredApiKey() {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) throw new ApiError(503, 'Gemini is not configured. The site owner must set GEMINI_API_KEY on the server.')
  return key
}

function authIsConfigured() {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim())
}

function getSupabaseAuthClient() {
  const url = process.env.SUPABASE_URL?.trim()
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    throw new ApiError(503, 'Supabase authentication is not configured on the server.')
  }

  const fingerprint = `${url}\0${anonKey}`
  if (!supabaseAuthClient || fingerprint !== supabaseAuthFingerprint) {
    try {
      supabaseAuthClient = createClient(url, anonKey, {
        auth: {
          autoRefreshToken: false,
          detectSessionInUrl: false,
          persistSession: false,
        },
      })
      supabaseAuthFingerprint = fingerprint
    } catch (error) {
      console.error(`Supabase auth client setup failed (${error.name}).`)
      throw new ApiError(503, 'Supabase authentication settings are invalid.')
    }
  }
  return supabaseAuthClient
}

async function requireAuthenticatedUser(request) {
  const authorization = request.headers.authorization || ''
  const token = authorization.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token || token.length > 8192) throw new ApiError(401, 'Sign in to use this feature.')
  const client = getSupabaseAuthClient()

  let result
  try {
    result = await client.auth.getUser(token)
  } catch (error) {
    console.error(`Supabase session verification failed (${error.name}).`)
    throw new ApiError(503, 'Could not verify your session. Try again.')
  }
  if (result.error) {
    if ([401, 403].includes(result.error.status)) {
      throw new ApiError(401, 'Your session is invalid or expired. Sign in again.')
    }
    console.error(`Supabase session verification failed (${result.error.name}).`)
    throw new ApiError(503, 'Could not verify your session. Try again.')
  }
  if (!result.data.user?.id) throw new ApiError(401, 'Your session is invalid or expired. Sign in again.')
  return result.data.user
}

function interactionText(response) {
  if (typeof response.output_text === 'string' && response.output_text.trim()) return response.output_text.trim()
  const parts = (response.steps || [])
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content || [])
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
  const output = parts.map((part) => part.text).join('\n').trim()
  if (!output) throw new ApiError(502, 'Gemini returned no text. Try again with a different prompt or video.')
  return output
}

async function requestGemini(payload, modelName) {
  const response = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': configuredApiKey(),
    },
    body: JSON.stringify({ model: modelName, ...payload }),
    signal: AbortSignal.timeout(85000),
  })
  if (!response.ok) {
    console.error(`Gemini request failed with HTTP ${response.status}.`)
    const status = response.status === 429 ? 429 : 502
    throw new ApiError(status, `Gemini returned HTTP ${response.status}. Check the server key, model access, and provider quota.`)
  }
  try {
    return await response.json()
  } catch {
    throw new ApiError(502, 'Gemini returned an unreadable response. Try again.')
  }
}

async function getGeminiInteraction(interactionId) {
  const response = await fetch(`${GEMINI_URL}/${encodeURIComponent(interactionId)}`, {
    headers: { 'x-goog-api-key': configuredApiKey() },
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) {
    console.error(`Gemini interaction lookup failed with HTTP ${response.status}.`)
    throw new ApiError(502, `Gemini status lookup failed (${response.status}). Try again.`)
  }
  try {
    return await response.json()
  } catch {
    throw new ApiError(502, 'Gemini returned an unreadable video status. Try again.')
  }
}

export function parseStudyGuide(output) {
  const json = output.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  let value
  try {
    value = JSON.parse(json)
  } catch {
    const start = json.indexOf('{')
    const end = json.lastIndexOf('}')
    try {
      if (start < 0 || end <= start) throw new Error('No JSON object.')
      value = JSON.parse(json.slice(start, end + 1))
    } catch {
      throw new ApiError(502, 'Gemini returned an invalid study guide. Please try again.')
    }
  }
  const validText = (text, max) => typeof text === 'string' && text.trim().length > 0 && text.length <= max
  if (
    !validText(value?.title, 120)
    || !validText(value?.summary, 5000)
    || !Array.isArray(value?.keyPoints)
    || value.keyPoints.length < 2
    || value.keyPoints.length > 8
    || !value.keyPoints.every((point) => validText(point, 600))
    || !Array.isArray(value?.questions)
    || value.questions.length < 2
    || value.questions.length > 8
    || !value.questions.every((item) => item && typeof item === 'object' && !Array.isArray(item)
      && validText(item.question, 500) && validText(item.answer, 1000))
  ) {
    throw new ApiError(502, 'Gemini returned an incomplete study guide. Please try again.')
  }
  return {
    title: value.title.trim(),
    summary: value.summary.trim(),
    keyPoints: value.keyPoints.map((point) => point.trim()),
    questions: value.questions.map(({ question, answer }) => ({ question: question.trim(), answer: answer.trim() })),
  }
}

function getAudioData(response) {
  if (typeof response.output_audio?.data === 'string') return response.output_audio.data
  const parts = (response.steps || [])
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content || [])
    .filter((part) => part.type === 'audio' && typeof part.data === 'string')
  return parts.at(-1)?.data || ''
}

function cleanupStudyJobs(now) {
  for (const [jobId, job] of studyJobs) {
    if (now - job.createdAt > 30 * 60 * 1000) studyJobs.delete(jobId)
  }
}

async function sendStudyJob(request, response, pathname, userId) {
  if (request.method !== 'GET') throw new ApiError(405, 'Use GET for this endpoint.')
  const jobId = pathname.match(/^\/api\/study\/jobs\/([0-9a-f-]{36})$/i)?.[1]
  const job = jobId && studyJobs.get(jobId)
  if (!job || job.userId !== userId) throw new ApiError(404, 'Video study request not found.')

  const now = Date.now()
  if (job.status === 'pending' && now - job.lastCheckedAt >= 2500) {
    job.lastCheckedAt = now
    try {
      const interaction = await getGeminiInteraction(job.interactionId)
      if (interaction.status === 'completed') {
        job.guide = parseStudyGuide(interactionText(interaction))
        job.status = 'completed'
      } else if (interaction.status === 'failed' || interaction.status === 'cancelled') {
        job.error = 'Gemini could not analyze this video. Check that it is public and that your provider quota is available.'
        job.status = 'failed'
      } else if (interaction.status !== 'in_progress' && interaction.status !== 'pending') {
        job.error = 'Gemini returned an unexpected video-analysis status. Please try again.'
        job.status = 'failed'
      }
    } catch (error) {
      job.error = error instanceof ApiError ? error.message : 'Could not check the video analysis status. Try again.'
      job.status = 'failed'
    }
  }

  sendJson(response, 200, job.status === 'completed'
    ? { status: job.status, guide: job.guide }
    : { status: job.status, ...(job.error ? { error: job.error } : {}) })
}

async function handleGeminiRoute(request, response, pathname) {
  if (pathname === '/api/health') {
    if (request.method !== 'GET') throw new ApiError(405, 'Use GET for this endpoint.')
    sendJson(response, 200, {
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      authConfigured: authIsConfigured(),
    })
    return
  }
  if (pathname.startsWith('/api/study/jobs/')) {
    const user = await requireAuthenticatedUser(request)
    await sendStudyJob(request, response, pathname, user.id)
    return
  }
  if (!['/api/story', '/api/study', '/api/speech'].includes(pathname)) {
    throw new ApiError(404, 'API route not found.')
  }
  if (request.method !== 'POST') throw new ApiError(405, 'Use POST for this endpoint.')
  const user = await requireAuthenticatedUser(request)
  configuredApiKey()
  const body = await readJsonBody(request)

  if (pathname === '/api/story') {
    const topic = requiredString(body, 'topic', 500)
    const genre = requiredString(body, 'genre', 40)
    const language = languages.get(requiredString(body, 'language', 4))
    if (!storyGenres.has(genre)) throw new ApiError(400, 'Choose a supported story style.')
    if (!language) throw new ApiError(400, 'Choose a supported story language.')
    enforceRateLimit(request)
    const responseData = await requestGemini({
      input: [{
        type: 'text',
        text: `Write an original, vivid ${genre.replace('-', ' ')} story in ${language}, inspired by this topic: "${topic}". Make it suitable for narration, about 250 words and no more than 2,700 characters. Return only the story, with a short title and readable paragraphs. Do not include explanations or markdown fences.`,
      }],
    }, process.env.GEMINI_MODEL || 'gemini-helium')
    const story = interactionText(responseData)
    if (story.length > 3000) throw new ApiError(502, 'The generated story was too long to narrate. Try a shorter topic.')
    sendJson(response, 200, { story })
    return
  }

  if (pathname === '/api/study') {
    const videoUrl = normalizeYouTubeVideoUrl(requiredString(body, 'url', 2048))
    const language = languages.get(requiredString(body, 'language', 4))
    if (!language) throw new ApiError(400, 'Choose a supported study-guide language.')
    enforceRateLimit(request)
    const responseData = await requestGemini({
      input: [
        {
          type: 'text',
          text: `Act as a careful study tutor. Analyze this public YouTube video and create a useful study guide in ${language}. Base every detail only on the video; if the video cannot be understood, say so rather than inventing facts. Return only valid JSON with this exact shape: {"title":"short title","summary":"clear 3-5 sentence summary","keyPoints":["3-6 concise key points"],"questions":[{"question":"recall question","answer":"short factual answer"}]}. Include 4-6 useful questions and answers. Do not use markdown fences.`,
        },
        { type: 'video', uri: videoUrl },
      ],
      background: true,
    }, process.env.GEMINI_MODEL || 'gemini-helium')
    if (typeof responseData.id !== 'string' || !responseData.id) {
      throw new ApiError(502, 'Gemini did not start the video analysis. Try again.')
    }
    const now = Date.now()
    cleanupStudyJobs(now)
    const jobId = randomUUID()
    const job = {
      createdAt: now,
      interactionId: responseData.id,
      userId: user.id,
      lastCheckedAt: 0,
      status: responseData.status === 'completed' ? 'completed' : 'pending',
    }
    if (job.status === 'completed') job.guide = parseStudyGuide(interactionText(responseData))
    if (responseData.status === 'failed' || responseData.status === 'cancelled') {
      job.status = 'failed'
      job.error = 'Gemini could not analyze this video. Check that it is public and that your provider quota is available.'
    }
    studyJobs.set(jobId, job)
    sendJson(response, 202, {
      jobId,
      status: job.status,
      ...(job.guide ? { guide: job.guide } : {}),
      ...(job.error ? { error: job.error } : {}),
    })
    return
  }

  const text = requiredString(body, 'text', MAX_SPEECH_CHARACTERS)
  const voice = requiredString(body, 'voice', 40)
  const language = languages.get(requiredString(body, 'language', 4))
  const accent = requiredString(body, 'accent', 80)
  if (!ttsVoices.has(voice)) throw new ApiError(400, 'Choose one of the available Gemini voices.')
  if (!language) throw new ApiError(400, 'Choose a supported speech language.')
  if (!ttsAccents.has(accent)) throw new ApiError(400, 'Choose a supported accent style.')
  enforceRateLimit(request)
  const style = `Speak in ${language} with clear pronunciation and natural pacing. ${accent === 'Natural' ? '' : `Use a ${accent} accent. `}Use an expressive but easy-to-follow narration style.`
  const responseData = await requestGemini({
    input: [{
      type: 'user_input',
      content: [{
        type: 'text',
        text,
        annotations: [{ type: 'speech_metadata', style }],
      }],
    }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
  }, process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts')

  const audioBase64 = getAudioData(responseData)
  if (!audioBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64)) {
    throw new ApiError(502, 'Gemini returned no playable audio. Try again.')
  }
  const audio = Buffer.from(audioBase64, 'base64')
  if (audio.length < 100 || audio.length > 15_000_000) {
    throw new ApiError(502, 'Gemini returned audio with an unexpected size. Try a shorter text.')
  }
  response.writeHead(200, {
    'Cache-Control': 'no-store',
    'Content-Length': audio.length,
    'Content-Type': 'audio/wav',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(audio)
}

export async function handleGeminiApi(request, response) {
  let pathname
  try {
    pathname = new URL(request.url || '/', 'http://localhost').pathname
  } catch {
    return false
  }
  if (!pathname.startsWith('/api/')) return false
  try {
    await handleGeminiRoute(request, response, pathname)
  } catch (error) {
    const status = error instanceof ApiError ? error.status : error.name === 'TimeoutError' ? 504 : 500
    const message = error instanceof ApiError
      ? error.message
      : status === 504
        ? 'Gemini took too long to respond. Try a shorter video or try again later.'
        : 'The Gemini request could not be completed. Check the server configuration and try again.'
    if (!(error instanceof ApiError)) console.error(`Gemini server error: ${error.message}`)
    if (!response.headersSent) sendJson(response, status, { error: message })
    else response.end()
  }
  return true
}

export function createGeminiMiddleware() {
  return (request, response, next) => {
    let pathname
    try {
      pathname = new URL(request.url || '/', 'http://localhost').pathname
    } catch {
      return next()
    }
    if (!pathname.startsWith('/api/')) return next()
    void handleGeminiApi(request, response)
  }
}
