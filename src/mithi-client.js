const modelBaseUrl = 'https://huggingface.co/Oomni/mithi-v1-edge/resolve/main/'
const sampleRate = 24000

export function createWavBlob(chunks) {
  const sampleCount = chunks.reduce((total, chunk) => total + chunk.length, 0)
  if (sampleCount === 0) throw new Error('Cannot create a WAV file without audio samples.')
  const buffer = new ArrayBuffer(44 + sampleCount * 2)
  const view = new DataView(buffer)
  const writeText = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index))
    }
  }

  writeText(0, 'RIFF')
  view.setUint32(4, 36 + sampleCount * 2, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, sampleCount * 2, true)

  let offset = 44
  for (const chunk of chunks) {
    for (const sample of chunk) {
      const clippedSample = Math.max(-1, Math.min(1, sample))
      view.setInt16(offset, clippedSample < 0 ? clippedSample * 32768 : clippedSample * 32767, true)
      offset += 2
    }
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

export function createMithiClient(onProgress) {
  const worker = new Worker('/mithi/worker.mjs', { type: 'module' })
  const pending = new Map()
  let nextRequestId = 0
  let resolveReady
  let rejectReady
  let readySettled = false
  let workerError = null
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })

  const rejectAll = (error) => {
    workerError = error
    if (!readySettled) {
      readySettled = true
      rejectReady(error)
    }
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }

  worker.addEventListener('message', ({ data }) => {
    if (data.type === 'progress') {
      onProgress(data)
      return
    }
    if (data.type === 'ready') {
      readySettled = true
      resolveReady()
      return
    }

    const request = pending.get(data.id)
    if (!request) {
      if (data.type === 'error') rejectAll(new Error(data.message))
      return
    }
    if (data.type === 'chunk') {
      request.chunks.push(data.audio)
    } else if (data.type === 'done') {
      pending.delete(data.id)
      if (request.chunks.length === 0) {
        request.reject(new Error('The Hindi voice model returned no audio.'))
      } else {
        request.resolve(createWavBlob(request.chunks))
      }
    } else if (data.type === 'error') {
      pending.delete(data.id)
      request.reject(new Error(data.message))
    }
  })

  worker.addEventListener('error', (event) => {
    rejectAll(new Error(event.message || 'The Hindi voice worker failed to start.'))
  })

  worker.postMessage({ type: 'init', base: modelBaseUrl, threads: 1 })

  return {
    ready,
    async synthesize(text, language, voice) {
      if (workerError) throw workerError
      await ready
      if (workerError) throw workerError
      const id = ++nextRequestId
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, chunks: [] })
        worker.postMessage({ type: 'synth', id, text, lang: language, voice, opts: { speed: 1, seed: 0 } })
      })
    },
    terminate() {
      worker.terminate()
      rejectAll(new Error('Hindi voice generation was stopped.'))
    },
  }
}
