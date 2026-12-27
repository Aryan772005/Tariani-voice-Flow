import assert from 'node:assert/strict'
import test from 'node:test'
import { createWavBlob } from './mithi-client.js'

test('Mithi audio chunks become a playable 24 kHz PCM WAV', async () => {
  const blob = createWavBlob([Float32Array.of(-1, 0, 1)])
  const bytes = new DataView(await blob.arrayBuffer())

  assert.equal(blob.type, 'audio/wav')
  assert.equal(bytes.getUint32(24, true), 24000)
  assert.equal(bytes.getUint16(20, true), 1)
  assert.equal(bytes.getUint16(34, true), 16)
  assert.equal(bytes.getInt16(44, true), -32768)
  assert.equal(bytes.getInt16(46, true), 0)
  assert.equal(bytes.getInt16(48, true), 32767)
})

test('Mithi rejects an empty audio response', () => {
  assert.throws(() => createWavBlob([]), /without audio samples/)
})
