import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { request as httpRequest } from 'node:http'
import { handleGeminiApi, normalizeYouTubeVideoUrl, parseStudyGuide } from './gemini-api.js'

async function withApiServer(callback) {
  const server = createServer((request, response) => {
    void handleGeminiApi(request, response)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    return await callback(server.address().port)
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

function callApi(port, path, body, ip, method = 'POST', accessToken = 'test-access-token') {
  const serializedBody = body === undefined ? '' : JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      hostname: '127.0.0.1',
      port,
      path,
      method,
      headers: {
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(body === undefined ? {} : {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(serializedBody),
        }),
        'cf-connecting-ip': ip,
      },
    }, (response) => {
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('end', () => resolve({
        status: response.statusCode,
        contentType: response.headers['content-type'],
        body: Buffer.concat(chunks),
      }))
    })
    request.on('error', reject)
    request.end(serializedBody)
  })
}

async function withFakeGemini(responseBodies, callback, inspectRequest = () => {}) {
  const originalFetch = globalThis.fetch
  const originalKey = process.env.GEMINI_API_KEY
  const originalSupabaseUrl = process.env.SUPABASE_URL
  const originalSupabaseAnonKey = process.env.SUPABASE_ANON_KEY
  const responses = Array.isArray(responseBodies) ? responseBodies : [responseBodies]
  let callIndex = 0
  process.env.GEMINI_API_KEY = 'test-only-not-a-real-key'
  process.env.SUPABASE_URL = 'https://auth.test'
  process.env.SUPABASE_ANON_KEY = 'test-public-anon-key'
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://auth.test/auth/v1/user')) {
      const headers = new Headers(options.headers)
      assert.equal(headers.get('apikey'), 'test-public-anon-key')
      const authorization = headers.get('authorization')
      assert.ok(['Bearer test-access-token', 'Bearer other-access-token'].includes(authorization))
      const userId = authorization === 'Bearer other-access-token' ? 'other-user-id' : 'test-user-id'
      return new Response(JSON.stringify({ id: userId, email: 'test@example.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/interactions(?:\/|$)/)
    assert.equal(options.headers['x-goog-api-key'], 'test-only-not-a-real-key')
    inspectRequest(url, options)
    const responseBody = responses[Math.min(callIndex, responses.length - 1)]
    callIndex += 1
    return new Response(JSON.stringify(responseBody), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    return await callback()
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalKey
    if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL
    else process.env.SUPABASE_URL = originalSupabaseUrl
    if (originalSupabaseAnonKey === undefined) delete process.env.SUPABASE_ANON_KEY
    else process.env.SUPABASE_ANON_KEY = originalSupabaseAnonKey
  }
}

async function withFakeSupabase(status, callback) {
  const originalFetch = globalThis.fetch
  const originalSupabaseUrl = process.env.SUPABASE_URL
  const originalSupabaseAnonKey = process.env.SUPABASE_ANON_KEY
  process.env.SUPABASE_URL = 'https://auth.test'
  process.env.SUPABASE_ANON_KEY = 'test-public-anon-key'
  globalThis.fetch = async (url, options) => {
    assert.ok(String(url).startsWith('https://auth.test/auth/v1/user'))
    const headers = new Headers(options.headers)
    assert.equal(headers.get('apikey'), 'test-public-anon-key')
    return new Response(JSON.stringify({ message: 'Invalid JWT' }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    return await callback()
  } finally {
    globalThis.fetch = originalFetch
    if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL
    else process.env.SUPABASE_URL = originalSupabaseUrl
    if (originalSupabaseAnonKey === undefined) delete process.env.SUPABASE_ANON_KEY
    else process.env.SUPABASE_ANON_KEY = originalSupabaseAnonKey
  }
}

test('YouTube study links normalize valid public video URLs', () => {
  assert.equal(
    normalizeYouTubeVideoUrl('https://youtu.be/9hE5-98ZeCg?t=20'),
    'https://www.youtube.com/watch?v=9hE5-98ZeCg',
  )
  assert.equal(
    normalizeYouTubeVideoUrl('https://www.youtube.com/shorts/9hE5-98ZeCg'),
    'https://www.youtube.com/watch?v=9hE5-98ZeCg',
  )
})

test('YouTube study links reject unrelated URLs and malformed video IDs', () => {
  assert.throws(() => normalizeYouTubeVideoUrl('https://example.com/watch?v=9hE5-98ZeCg'), /public YouTube video links/)
  assert.throws(() => normalizeYouTubeVideoUrl('https://www.youtube.com/watch?v=short'), /valid YouTube video link/)
})

test('Gemini study output is parsed and validated before returning to the client', () => {
  const guide = parseStudyGuide(JSON.stringify({
    title: 'Photosynthesis',
    summary: 'Plants convert light into stored energy.',
    keyPoints: ['Chlorophyll captures light.', 'Plants use water and carbon dioxide.'],
    questions: [{ question: 'What captures light?', answer: 'Chlorophyll.' }, { question: 'What do plants use?', answer: 'Water and carbon dioxide.' }],
  }))

  assert.equal(guide.title, 'Photosynthesis')
  assert.equal(guide.questions.length, 2)
})

test('Gemini study output rejects malformed questions', () => {
  assert.throws(() => parseStudyGuide(JSON.stringify({
    title: 'Topic',
    summary: 'Summary.',
    keyPoints: ['One point.', 'Another point.'],
    questions: [null, { question: 'Why?', answer: 'Because.' }],
  })), /incomplete study guide/)
})

test('Gemini endpoints reject missing and invalid Supabase sessions', async () => {
  const missingToken = await withApiServer((port) => callApi(
    port,
    '/api/story',
    { topic: 'test', genre: 'adventure', language: 'en' },
    'test-auth-missing-ip',
    'POST',
    null,
  ))
  assert.equal(missingToken.status, 401)

  await withFakeSupabase(401, async () => {
    const invalidToken = await withApiServer((port) => callApi(
      port,
      '/api/story',
      { topic: 'test', genre: 'adventure', language: 'en' },
      'test-auth-invalid-ip',
      'POST',
      'invalid-access-token',
    ))
    assert.equal(invalidToken.status, 401)
    assert.match(JSON.parse(invalidToken.body).error, /session is invalid or expired/)
  })
})

test('story endpoint calls Gemini on the server and returns generated text', async () => {
  await withFakeGemini({ output_text: 'The Lantern Fox\n\nA brave fox discovers a quiet secret.' }, async () => {
    const result = await withApiServer((port) => callApi(port, '/api/story', {
      topic: 'a fox finds a secret',
      genre: 'adventure',
      language: 'en',
    }, 'test-story-ip'))

    assert.equal(result.status, 200)
    assert.equal(JSON.parse(result.body).story, 'The Lantern Fox\n\nA brave fox discovers a quiet secret.')
  })
})

test('study endpoint sends a normalized YouTube video URI to Gemini', async () => {
  const output = JSON.stringify({
    title: 'Photosynthesis',
    summary: 'Plants turn light into stored energy.',
    keyPoints: ['Chlorophyll captures light.', 'Plants use water and carbon dioxide.'],
    questions: [{ question: 'What captures light?', answer: 'Chlorophyll.' }, { question: 'What do plants use?', answer: 'Water and carbon dioxide.' }],
  })
  const inspectRequest = (url, options) => {
    if (options.method !== 'POST') return
    const payload = JSON.parse(options.body)
    assert.equal(payload.background, true)
    assert.equal(payload.input[1].uri, 'https://www.youtube.com/watch?v=9hE5-98ZeCg')
  }
  await withFakeGemini([
    { id: 'gemini-interaction-test', status: 'in_progress' },
    { status: 'completed', output_text: output },
  ], async () => {
    await withApiServer(async (port) => {
      const started = await callApi(port, '/api/study', {
      url: 'https://youtu.be/9hE5-98ZeCg?t=20',
      language: 'en',
      }, 'test-study-ip')
      assert.equal(started.status, 202)
      const { jobId } = JSON.parse(started.body)
      const completed = await callApi(port, `/api/study/jobs/${jobId}`, undefined, 'test-study-ip', 'GET')

      assert.equal(completed.status, 200)
      assert.equal(JSON.parse(completed.body).guide.title, 'Photosynthesis')
    })
  }, inspectRequest)
})

test('study endpoint surfaces a failed Gemini background interaction', async () => {
  await withFakeGemini([
    { id: 'gemini-interaction-failed-test', status: 'in_progress' },
    { status: 'failed' },
  ], async () => {
    await withApiServer(async (port) => {
      const started = await callApi(port, '/api/study', {
        url: 'https://youtu.be/9hE5-98ZeCg',
        language: 'en',
      }, 'test-study-failure-ip')
      const { jobId } = JSON.parse(started.body)
      const result = await callApi(port, `/api/study/jobs/${jobId}`, undefined, 'test-study-failure-ip', 'GET')
      const body = JSON.parse(result.body)

      assert.equal(result.status, 200)
      assert.equal(body.status, 'failed')
      assert.match(body.error, /could not analyze this video/)
    })
  })
})

test('study job lookup rejects unknown job IDs', async () => {
  await withFakeGemini({ output_text: '' }, async () => {
    const result = await withApiServer((port) => callApi(
      port,
      '/api/study/jobs/00000000-0000-4000-8000-000000000000',
      undefined,
      'test-study-unknown-ip',
      'GET',
    ))

    assert.equal(result.status, 404)
    assert.match(JSON.parse(result.body).error, /not found/)
  })
})

test('study jobs cannot be read by another authenticated user', async () => {
  await withFakeGemini({ id: 'gemini-interaction-owner-test', status: 'in_progress' }, async () => {
    await withApiServer(async (port) => {
      const started = await callApi(port, '/api/study', {
        url: 'https://youtu.be/9hE5-98ZeCg',
        language: 'en',
      }, 'test-study-owner-ip')
      const { jobId } = JSON.parse(started.body)
      const result = await callApi(
        port,
        `/api/study/jobs/${jobId}`,
        undefined,
        'test-study-owner-ip',
        'GET',
        'other-access-token',
      )

      assert.equal(started.status, 202)
      assert.equal(result.status, 404)
    })
  })
})

test('speech endpoint returns audio bytes from Gemini without exposing provider credentials', async () => {
  const audioData = Buffer.alloc(200, 1).toString('base64')
  await withFakeGemini({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: audioData }] }] }, async () => {
    const result = await withApiServer((port) => callApi(port, '/api/speech', {
      text: 'नमस्ते',
      voice: 'Kore',
      language: 'hi',
      accent: 'North Indian Hindi',
    }, 'test-speech-ip'))

    assert.equal(result.status, 200)
    assert.equal(result.contentType, 'audio/wav')
    assert.equal(result.body.length, 200)
  })
})
