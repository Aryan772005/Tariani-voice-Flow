import { useEffect, useRef, useState } from 'react'
import AuthPage from './AuthPage.jsx'
import { createMithiClient } from './mithi-client.js'
import { supabase, supabaseConfigured } from './supabase.js'
import './App.css'

const geminiVoices = [
  ['Kore', 'Female · clear'],
  ['Aoede', 'Female · expressive'],
  ['Leda', 'Female · warm'],
  ['Zephyr', 'Female · bright'],
  ['Puck', 'Male · lively'],
  ['Charon', 'Male · deep'],
  ['Fenrir', 'Male · energetic'],
  ['Orus', 'Male · firm'],
].map(([voice, description]) => ({
  voice_id: `gemini:${voice}`,
  modelVoice: voice,
  name: voice,
  description: `Gemini TTS · ${description}`,
  source: 'Gemini Cloud',
  model: 'gemini-tts',
}))

const mithiVoices = [
  ['satvik', 'Satvik', 'Male'],
  ['charvi', 'Charvi', 'Female'],
  ['anirban', 'Anirban', 'Male'],
  ['ahana', 'Ahana', 'Female'],
  ['nakul', 'Nakul', 'Male'],
  ['vaidehi', 'Vaidehi', 'Female'],
  ['vasant', 'Vasant', 'Male'],
  ['malini', 'Malini', 'Female'],
  ['siddhant', 'Siddhant', 'Male'],
  ['jahnavi', 'Jahnavi', 'Female'],
].map(([modelVoice, name, gender]) => ({
  voice_id: `mithi-${modelVoice}`,
  modelVoice,
  name,
  description: `Mithi · Indian voice · ${gender}`,
  source: 'Local AI',
  model: 'mithi',
}))

const localVoices = mithiVoices
const accentStyles = [
  'Natural',
  'North Indian Hindi',
  'Mumbai Hindi',
  'Bhojpuri-influenced Hindi',
  'Indian English',
  'British English',
  'American English',
  'Australian English',
]
const mithiLanguages = [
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
]
const mithiPreviewText = {
  hi: 'नमस्ते! यह मेरी आवाज़ का एक छोटा-सा नमूना है।',
  en: 'Hello! This is a short sample of my voice.',
  bn: 'নমস্কার! এটি আমার কণ্ঠের একটি ছোট নমুনা।',
  gu: 'નમસ્તે! આ મારા અવાજનો એક નાનો નમૂનો છે.',
  kn: 'ನಮಸ್ಕಾರ! ಇದು ನನ್ನ ಧ್ವನಿಯ ಒಂದು ಚಿಕ್ಕ ಮಾದರಿ.',
  ml: 'നമസ്കാരം! ഇതെന്റെ ശബ്ദത്തിന്റെ ഒരു ചെറിയ മാതൃകയാണ്.',
  mr: 'नमस्कार! हा माझ्या आवाजाचा एक छोटा नमुना आहे.',
  or: 'ନମସ୍କାର! ଏହା ମୋ ସ୍ୱରର ଏକ ଛୋଟ ନମୁନା।',
  pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਇਹ ਮੇਰੀ ਆਵਾਜ਼ ਦਾ ਇੱਕ ਛੋਟਾ ਨਮੂਨਾ ਹੈ।',
  ta: 'வணக்கம்! இது என் குரலின் ஒரு சிறிய மாதிரி.',
  te: 'నమస్కారం! ఇది నా స్వరానికి ఒక చిన్న నమూనా.',
}

function bearerHeaders(accessToken) {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
}

async function postApiJson(path, payload, accessToken) {
  let response
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...bearerHeaders(accessToken) },
      body: JSON.stringify(payload),
    })
  } catch {
    throw new Error('Cannot reach the app server. Start the backend and try again.')
  }
  let result
  try {
    result = await response.json()
  } catch {
    throw new Error('The app server returned an invalid response.')
  }
  if (!response.ok) throw new Error(result.error || `The request failed (${response.status}).`)
  return result
}

async function getApiJson(path, accessToken) {
  let response
  try {
    response = await fetch(path, { headers: bearerHeaders(accessToken) })
  } catch {
    throw new Error('Cannot reach the app server while checking video progress.')
  }
  let result
  try {
    result = await response.json()
  } catch {
    throw new Error('The app server returned an invalid progress response.')
  }
  if (!response.ok) throw new Error(result.error || `The request failed (${response.status}).`)
  return result
}

async function requestGeminiAudio(text, voice, language, accent, accessToken) {
  const response = await fetch('/api/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...bearerHeaders(accessToken) },
    body: JSON.stringify({ text, voice, language, accent }),
  })
  if (!response.ok) {
    let result
    try {
      result = await response.json()
    } catch {
      throw new Error(`Cloud speech failed (${response.status}).`)
    }
    throw new Error(result.error || `Cloud speech failed (${response.status}).`)
  }
  if (!response.headers.get('content-type')?.includes('audio/')) {
    throw new Error('The server did not return playable audio.')
  }
  return response.blob()
}

function getSystemVoices() {
  if (!window.speechSynthesis) return []
  return window.speechSynthesis.getVoices().map((browserVoice) => ({
    voice_id: `system:${browserVoice.voiceURI || `${browserVoice.name}-${browserVoice.lang}`}`,
    name: browserVoice.name,
    source: /microsoft/i.test(browserVoice.name) ? 'Microsoft' : 'System',
    description: `${new Intl.DisplayNames(['en'], { type: 'language' }).of(browserVoice.lang?.split('-')[0] || 'und')} · ${browserVoice.lang || 'Unknown'}${browserVoice.default ? ' · Default' : ''}`,
    browserVoice,
  }))
}

function getPreferredVoiceId(voices) {
  return voices.find((voice) => voice.model === 'gemini-tts')?.voice_id
    || voices.find((voice) => voice.source === 'Microsoft' && voice.browserVoice.default)?.voice_id
    || voices.find((voice) => voice.browserVoice?.default)?.voice_id
    || voices.find((voice) => voice.source === 'Microsoft')?.voice_id
    || voices.find((voice) => voice.browserVoice)?.voice_id
    || localVoices[0].voice_id
}

function getFreeUsage() {
  const today = new Date().toISOString().slice(0, 10)
  const stored = JSON.parse(window.localStorage.getItem('tariani-voice-free-usage') || 'null')
  const used = stored?.date === today && Number.isInteger(stored.used) ? stored.used : 0
  const resetAt = new Date(`${today}T00:00:00.000Z`)
  resetAt.setUTCDate(resetAt.getUTCDate() + 1)
  return { limit: 5, remaining: Math.max(0, 5 - used), maxCharacters: 3000, resetAt: resetAt.toISOString(), used }
}

function SpeechStudio({ session }) {
  const [voices, setVoices] = useState(() => [...geminiVoices, ...getSystemVoices(), ...localVoices])
  const [previewAudioUrl, setPreviewAudioUrl] = useState('')
  const [previewAudioVoiceId, setPreviewAudioVoiceId] = useState('')
  const [previewingVoiceId, setPreviewingVoiceId] = useState('')
  const [voiceId, setVoiceId] = useState(() => getPreferredVoiceId(voices))
  const [inputMode, setInputMode] = useState('story')
  const [prompt, setPrompt] = useState('')
  const [directText, setDirectText] = useState('')
  const [studySourceUrl, setStudySourceUrl] = useState('')
  const [studyGuide, setStudyGuide] = useState(null)
  const [studyActionMessage, setStudyActionMessage] = useState('')
  const [mithiLanguage, setMithiLanguage] = useState('hi')
  const [accentStyle, setAccentStyle] = useState('Natural')
  const [genre, setGenre] = useState('adventure')
  const [story, setStory] = useState('')
  const [voiceSearch, setVoiceSearch] = useState('')
  const [voiceSource, setVoiceSource] = useState('all')
  const [showAllVoices, setShowAllVoices] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [storyActionMessage, setStoryActionMessage] = useState('')
  const [audioUrl, setAudioUrl] = useState('')
  const [audioLabel, setAudioLabel] = useState('Story narration')
  const [usage, setUsage] = useState(getFreeUsage)
  const [geminiConfigured, setGeminiConfigured] = useState(null)
  const [serverAuthConfigured, setServerAuthConfigured] = useState(null)
  const notice = 'Gemini creates stories and study guides from public YouTube videos. Gemini voices generate downloadable speech online; Mithi remains available as an on-device option.'
  const [modelProgress, setModelProgress] = useState('')
  const [systemSpeechStatus, setSystemSpeechStatus] = useState('')
  const mithiClientRef = useRef(null)

  useEffect(() => {
    let active = true
    fetch('/api/health')
      .then((response) => response.json())
      .then((result) => {
        if (active) {
          setGeminiConfigured(Boolean(result.configured))
          setServerAuthConfigured(Boolean(result.authConfigured))
        }
      })
      .catch(() => {
        if (active) {
          setGeminiConfigured(false)
          setServerAuthConfigured(false)
        }
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const updateSystemVoices = () => {
      const systemVoices = getSystemVoices()
      const availableVoices = [...geminiVoices, ...systemVoices, ...localVoices]
      setVoices(availableVoices)
      setVoiceId((currentVoiceId) => {
        if (availableVoices.some((voice) => voice.voice_id === currentVoiceId)) return currentVoiceId
        return getPreferredVoiceId(availableVoices)
      })
    }
    window.speechSynthesis?.addEventListener('voiceschanged', updateSystemVoices)
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', updateSystemVoices)
  }, [])

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl)
    }
  }, [audioUrl])

  useEffect(() => {
    return () => {
      if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl)
    }
  }, [previewAudioUrl])

  useEffect(() => {
    return () => mithiClientRef.current?.terminate()
  }, [])

  function updateStory(value) {
    setStory(value)
    setAudioUrl('')
    setStoryActionMessage('')
    window.speechSynthesis?.cancel()
    setSystemSpeechStatus('')
  }

  async function copyStory() {
    try {
      await window.navigator.clipboard.writeText(story)
      setStoryActionMessage('Story copied to clipboard.')
    } catch {
      setError('Clipboard access is unavailable. Select the story text to copy it.')
    }
  }

  function downloadStoryText() {
    const file = new Blob([story], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = 'tariani-story.txt'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function createStudyGuideFromVideo() {
    setError('')
    setStudyActionMessage('')
    setAudioUrl('')
    if (!studySourceUrl.trim()) {
      setError('Paste a public YouTube video link to create a study guide.')
      return
    }
    if (!takeFreeGeneration()) {
      setError('You have used all five free AI actions for today. Your allowance resets at midnight UTC.')
      return
    }
    setStudyGuide(null)
    setGenerating(true)
    setModelProgress('Analyzing the public YouTube video with Gemini...')
    try {
      const started = await postApiJson('/api/study', { url: studySourceUrl.trim(), language: mithiLanguage }, session.access_token)
      if (!started.jobId) throw new Error('Gemini did not start the video analysis.')
      if (started.status === 'failed') throw new Error(started.error || 'Gemini could not analyze this video.')
      if (started.status === 'completed') {
        setStudyGuide(started.guide)
        setStudyActionMessage('Study guide generated with Gemini.')
        return
      }

      for (let attempt = 1; attempt <= 200; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 3000))
        setModelProgress(`Gemini is analyzing the video… ${Math.ceil(attempt * 3 / 60)} min`)
        const result = await getApiJson(`/api/study/jobs/${encodeURIComponent(started.jobId)}`, session.access_token)
        if (result.status === 'completed') {
          setStudyGuide(result.guide)
          setStudyActionMessage('Study guide generated with Gemini.')
          return
        }
        if (result.status === 'failed') throw new Error(result.error || 'Gemini could not analyze this video.')
      }
      throw new Error('The video is still processing. Try again later; Gemini may continue working in the background.')
    } catch (studyError) {
      refundFreeGeneration()
      setError(studyError.message)
    } finally {
      setGenerating(false)
      setModelProgress('')
    }
  }

  async function copyStudySummary() {
    try {
      await window.navigator.clipboard.writeText(studyGuide.summary)
      setStudyActionMessage('Summary copied to clipboard.')
    } catch {
      setError('Clipboard access is unavailable. Select the summary text to copy it.')
    }
  }

  function downloadStudyGuide() {
    const content = [
      studyGuide.title,
      '',
      'SUMMARY',
      studyGuide.summary,
      '',
      'KEY POINTS',
      ...studyGuide.keyPoints.map((point) => `- ${point}`),
      '',
      'PRACTICE QUESTIONS',
      ...studyGuide.questions.flatMap(({ question, answer }, index) => [`${index + 1}. ${question}`, `Answer: ${answer}`]),
    ].join('\n')
    const file = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = 'tariani-study-guide.txt'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function takeFreeGeneration() {
    const currentUsage = getFreeUsage()
    if (currentUsage.remaining === 0) return false
    window.localStorage.setItem('tariani-voice-free-usage', JSON.stringify({
      date: new Date().toISOString().slice(0, 10),
      used: currentUsage.used + 1,
    }))
    setUsage(getFreeUsage())
    return true
  }

  function refundFreeGeneration() {
    const currentUsage = getFreeUsage()
    const used = Math.max(0, currentUsage.used - 1)
    window.localStorage.setItem('tariani-voice-free-usage', JSON.stringify({
      date: new Date().toISOString().slice(0, 10),
      used,
    }))
    setUsage(getFreeUsage())
  }

  function speakText(text, voice) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance || !voice?.browserVoice) {
      setError('This browser does not provide the selected system voice.')
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new window.SpeechSynthesisUtterance(text)
    utterance.voice = voice.browserVoice
    utterance.lang = voice.browserVoice.lang
    utterance.onstart = () => setSystemSpeechStatus(`Playing with ${voice.name} · ${voice.browserVoice.lang}`)
    utterance.onend = () => setSystemSpeechStatus('Finished')
    utterance.onerror = (event) => {
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        setError(`The system voice could not play this text. ${event.error}`)
      }
      setSystemSpeechStatus('')
    }
    setSystemSpeechStatus(`Starting ${voice.name}...`)
    window.speechSynthesis.speak(utterance)
  }

  function pauseOrResumeSystemSpeech() {
    if (!window.speechSynthesis) return
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume()
      setSystemSpeechStatus('Playing system voice')
    } else {
      window.speechSynthesis.pause()
      setSystemSpeechStatus('Paused')
    }
  }

  function stopSystemSpeech() {
    window.speechSynthesis?.cancel()
    setSystemSpeechStatus('')
  }

  async function generateLocalAudio(text, selectedVoiceId) {
    window.speechSynthesis?.cancel()
    setSystemSpeechStatus('')
    const selectedVoice = voices.find((voice) => voice.voice_id === selectedVoiceId)
    if (!selectedVoice) throw new Error('Choose an available voice first.')

    setModelProgress('Loading the local voice model...')
    if (!mithiClientRef.current) {
      mithiClientRef.current = createMithiClient(({ stage, loaded, total }) => {
        if (stage.startsWith('Downloading') && total > 0) {
          setModelProgress(`Downloading voice model: ${Math.round((loaded / total) * 100)}%`)
        } else if (stage.startsWith('Loading')) {
          setModelProgress('Loading the voice model on this device...')
        } else {
          setModelProgress('Preparing the voice engine...')
        }
      })
    }
    const mithiClient = mithiClientRef.current
    try {
      await mithiClient.ready
    } catch (loadError) {
      mithiClient.terminate()
      if (mithiClientRef.current === mithiClient) mithiClientRef.current = null
      throw loadError
    }
    setModelProgress(`Generating ${mithiLanguages.find(([code]) => code === mithiLanguage)?.[1]} WAV narration...`)
    return mithiClient.synthesize(text, mithiLanguage, selectedVoice.modelVoice)
  }

  async function generateGeminiAudio(text, voice) {
    window.speechSynthesis?.cancel()
    setSystemSpeechStatus('')
    setModelProgress('Generating downloadable speech with Gemini...')
    return requestGeminiAudio(text, voice.modelVoice, mithiLanguage, accentStyle, session.access_token)
  }

  async function previewVoice(voice) {
    setError('')
    if (voice.browserVoice) {
      const language = voice.browserVoice.lang?.split('-')[0] || 'en'
      speakText(mithiPreviewText[language] || `Hello, this is a preview of ${voice.name}.`, voice)
      return
    }
    const cloudPreview = voice.model === 'gemini-tts'
    if (cloudPreview && !takeFreeGeneration()) {
      setError('You have used all five free AI actions for today. Your allowance resets at midnight UTC.')
      return
    }
    setPreviewingVoiceId(voice.voice_id)
    setModelProgress('')
    try {
      const sampleText = mithiPreviewText[mithiLanguage]
      const audioBlob = cloudPreview
        ? await generateGeminiAudio(sampleText, voice)
        : await generateLocalAudio(sampleText, voice.voice_id)
      setPreviewAudioUrl(URL.createObjectURL(audioBlob))
      setPreviewAudioVoiceId(voice.voice_id)
    } catch (previewError) {
      if (cloudPreview) refundFreeGeneration()
      setError(`Could not create the voice preview. ${previewError.message}`)
    } finally {
      setPreviewingVoiceId('')
      setModelProgress('')
    }
  }

  async function writeAndNarrate(event) {
    event.preventDefault()
    if (inputMode === 'study') {
      await createStudyGuideFromVideo()
      return
    }
    setError('')
    setAudioUrl('')
    setAudioLabel('Story narration')
    window.speechSynthesis?.cancel()
    setSystemSpeechStatus('')
    const inputText = inputMode === 'story' ? prompt.trim() : directText.trim()
    if (!inputText) {
      setError(inputMode === 'story' ? 'Enter a story idea first.' : 'Enter text to narrate first.')
      return
    }
    const selectedVoice = voices.find((voice) => voice.voice_id === voiceId)
    if (!selectedVoice) {
      setError('Choose an available voice first.')
      return
    }
    if (!takeFreeGeneration()) {
      setError('You have used all five free AI actions for today. Your allowance resets at midnight UTC.')
      return
    }
    setGenerating(true)
    setModelProgress('')
    try {
      let narrationText = inputText
      if (inputMode === 'story') {
        setModelProgress('Writing your story with Gemini...')
        const result = await postApiJson('/api/story', { topic: inputText, genre, language: mithiLanguage }, session.access_token)
        narrationText = result.story
      }
      setStory(narrationText)
      if (selectedVoice.browserVoice) {
        speakText(narrationText, selectedVoice)
      } else if (selectedVoice.model === 'gemini-tts') {
        const audioBlob = await generateGeminiAudio(narrationText, selectedVoice)
        setAudioUrl(URL.createObjectURL(audioBlob))
      } else {
        const audioBlob = await generateLocalAudio(narrationText, voiceId)
        setAudioUrl(URL.createObjectURL(audioBlob))
      }
    } catch (generationError) {
      refundFreeGeneration()
      setError(generationError.message)
    } finally {
      setGenerating(false)
      setModelProgress('')
    }
  }

  async function narrateEditedStory() {
    setError('')
    setAudioUrl('')
    setAudioLabel('Story narration')
    window.speechSynthesis?.cancel()
    setSystemSpeechStatus('')
    if (!story.trim()) {
      setError('Write or generate a story before narrating it.')
      return
    }
    const selectedVoice = voices.find((voice) => voice.voice_id === voiceId)
    if (!selectedVoice) {
      setError('Choose an available voice first.')
      return
    }
    if (!takeFreeGeneration()) {
      setError('You have used all five free AI actions for today. Your allowance resets at midnight UTC.')
      return
    }
    setGenerating(true)
    setModelProgress('')
    try {
      if (selectedVoice.browserVoice) {
        speakText(story, selectedVoice)
      } else if (selectedVoice.model === 'gemini-tts') {
        const audioBlob = await generateGeminiAudio(story, selectedVoice)
        setAudioUrl(URL.createObjectURL(audioBlob))
      } else {
        const audioBlob = await generateLocalAudio(story, voiceId)
        setAudioUrl(URL.createObjectURL(audioBlob))
      }
    } catch (generationError) {
      refundFreeGeneration()
      setError(generationError.message)
    } finally {
      setGenerating(false)
      setModelProgress('')
    }
  }

  async function narrateStudySummary() {
    setError('')
    setAudioUrl('')
    setAudioLabel('Study summary')
    window.speechSynthesis?.cancel()
    setSystemSpeechStatus('')
    const selectedVoice = voices.find((voice) => voice.voice_id === voiceId)
    if (!selectedVoice) {
      setError('Choose an available voice first.')
      return
    }
    if (!takeFreeGeneration()) {
      setError('You have used all five free AI actions for today. Your allowance resets at midnight UTC.')
      return
    }
    setGenerating(true)
    setModelProgress('')
    try {
      if (selectedVoice.browserVoice) {
        speakText(studyGuide.summary, selectedVoice)
      } else if (selectedVoice.model === 'gemini-tts') {
        const audioBlob = await generateGeminiAudio(studyGuide.summary, selectedVoice)
        setAudioUrl(URL.createObjectURL(audioBlob))
      } else {
        const audioBlob = await generateLocalAudio(studyGuide.summary, voiceId)
        setAudioUrl(URL.createObjectURL(audioBlob))
      }
    } catch (generationError) {
      refundFreeGeneration()
      setError(generationError.message)
    } finally {
      setGenerating(false)
      setModelProgress('')
    }
  }

  const filteredVoices = voices.filter((voice) => {
    const matchesSource = voiceSource === 'all' || (
      voiceSource === 'gemini'
        ? voice.source === 'Gemini Cloud'
        : voiceSource === 'local'
        ? voice.source === 'Local AI'
        : voiceSource === 'microsoft'
          ? voice.source === 'Microsoft'
          : voiceSource === 'system'
            ? voice.source === 'System'
            : true
    )
    const search = voiceSearch.trim().toLowerCase()
    return matchesSource && (!search || `${voice.name} ${voice.description}`.toLowerCase().includes(search))
  })
  const visibleVoices = showAllVoices ? filteredVoices : filteredVoices.slice(0, 12)
  const selectedVoice = voices.find((voice) => voice.voice_id === voiceId)
  const selectedLanguageName = mithiLanguages.find(([code]) => code === mithiLanguage)?.[1] || 'Hindi'

  return (
    <section className="speech-studio" id="studio">
      <div className="studio-heading">
        <div>
          <div className="eyebrow">Tariani Voice Studio</div>
          <h2>Learn it.<br />Hear it <em>your way.</em></h2>
        </div>
        <p>Create original stories with Gemini, or switch to Study mode to turn a public YouTube link into notes and questions.</p>
      </div>
      {notice && <p className="free-mode-notice" role="status">{notice}</p>}
      {serverAuthConfigured === false && <p className="studio-error" role="alert">Server authentication is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in the server .env file.</p>}
      {geminiConfigured === false && <p className="studio-error" role="alert">Gemini is not connected. The site owner must set a new GEMINI_API_KEY in the server environment before cloud stories, study guides, and voices can work.</p>}
      <aside className="ad-placeholder" aria-label="Advertisement space">
        <span>Ad space</span>
        <small>Ads can be enabled after approval from an advertising provider.</small>
      </aside>
      {usage && (
        <div className="usage-banner">
          <span>{usage.remaining} of {usage.limit} free AI actions left today on this browser</span>
          <span>Up to {usage.maxCharacters.toLocaleString()} characters each · Resets {new Date(usage.resetAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' })}</span>
        </div>
      )}
      <div className="generator-card">
        <div className="voice-library-header" id="voice-library">
          <div><span className="field-label">Choose a voice</span><p>Pick a voice and listen to its preview.</p></div>
          <div className="voice-filters">
            <input aria-label="Search voices" value={voiceSearch} onChange={(event) => { setVoiceSearch(event.target.value); setShowAllVoices(false) }} placeholder="Search voices" />
            <select aria-label="Filter voices" value={voiceSource} onChange={(event) => { setVoiceSource(event.target.value); setShowAllVoices(false) }}>
              <option value="all">All voices</option>
              <option value="gemini">Gemini cloud voices</option>
              <option value="microsoft">Microsoft voices</option>
              <option value="system">Other system voices</option>
              <option value="local">Local AI voices</option>
            </select>
          </div>
        </div>
        <div className="voice-grid">
          {visibleVoices.map((voice) => (
            <article className={`voice-option ${voiceId === voice.voice_id ? 'selected' : ''}`} key={`${voice.source}-${voice.voice_id}`}>
              <button type="button" className="voice-select" onClick={() => setVoiceId(voice.voice_id)} aria-pressed={voiceId === voice.voice_id} disabled={generating || Boolean(previewingVoiceId)}>
                <span className="voice-avatar">{voice.name.slice(0, 1)}</span>
                <span className="voice-details"><b>{voice.name}</b><small>{voice.description || voice.source}</small></span>
                <span className="voice-source">{voice.source === 'Gemini Cloud' ? 'GEMINI CLOUD' : voice.source === 'Microsoft' ? 'MICROSOFT' : voice.source === 'System' ? 'SYSTEM' : 'LOCAL AI'}</span>
              </button>
              {previewAudioVoiceId === voice.voice_id && previewAudioUrl
                ? <audio className="local-voice-preview" controls src={previewAudioUrl}>Preview {voice.name}</audio>
                : <button className="device-preview" type="button" disabled={generating || Boolean(previewingVoiceId)} onClick={() => previewVoice(voice)}>{previewingVoiceId === voice.voice_id ? 'Creating preview...' : 'Preview voice'}</button>}
            </article>
          ))}
          {visibleVoices.length === 0 && <p className="voice-loading">{voiceSource === 'microsoft' ? 'No Microsoft voices are available. Install a Windows Hindi speech pack, then reopen this site in Edge.' : 'No voices match that search.'}</p>}
        </div>
        {filteredVoices.length > 12 && <button className="show-voices" type="button" onClick={() => setShowAllVoices(!showAllVoices)}>{showAllVoices ? 'Show fewer voices' : `Show all ${filteredVoices.length} voices`}</button>}

        <form className="story-form" onSubmit={writeAndNarrate}>
          <div className="studio-mode-switch" role="group" aria-label="Choose a mode">
            <button type="button" className={inputMode === 'story' ? 'active' : ''} aria-pressed={inputMode === 'story'} onClick={() => setInputMode('story')}>Create a story</button>
            <button type="button" className={inputMode === 'text' ? 'active' : ''} aria-pressed={inputMode === 'text'} onClick={() => setInputMode('text')}>Read my text</button>
            <button type="button" className={inputMode === 'study' ? 'active' : ''} aria-pressed={inputMode === 'study'} onClick={() => setInputMode('study')}>Study a YouTube video</button>
          </div>
          {inputMode === 'study' ? (
            <div className="study-input">
              <label className="field-label" htmlFor="study-source-url">Public YouTube video link</label>
              <input className="study-video-url" id="study-source-url" type="url" value={studySourceUrl} onChange={(event) => { setStudySourceUrl(event.target.value); setStudyGuide(null); setStudyActionMessage('') }} placeholder="https://www.youtube.com/watch?v=..." />
              <p className="study-source-help">Paste the video link only. Gemini analyzes the public video and creates a summary, key points, and questions. Private, age-restricted, or unavailable videos may not work.</p>
              {studyActionMessage && <p className="study-action-message" role="status">{studyActionMessage}</p>}
            </div>
          ) : (
            <>
              <label className="field-label" htmlFor="story-prompt">{inputMode === 'story' ? 'What should the story be about?' : 'Text to narrate'}</label>
              {inputMode === 'story'
                ? <textarea id="story-prompt" value={prompt} maxLength={500} onChange={(event) => setPrompt(event.target.value)} placeholder="A curious fox finds a hidden city beneath the forest..." />
                : <textarea id="story-prompt" value={directText} maxLength={3000} onChange={(event) => setDirectText(event.target.value)} placeholder="Paste or type the text in your selected speech language." />}
            </>
          )}
          <div className={`story-controls ${inputMode !== 'story' ? 'text-mode' : ''} ${selectedVoice?.model === 'mithi' ? 'mithi-mode' : ''} ${selectedVoice?.model === 'gemini-tts' ? 'cloud-mode' : ''}`}>
            {inputMode === 'story' && <label>
              <span className="field-label">Story style</span>
              <select value={genre} onChange={(event) => setGenre(event.target.value)}>
                <option value="adventure">Adventure</option>
                <option value="fantasy">Fantasy</option>
                <option value="mystery">Mystery</option>
                <option value="science-fiction">Science fiction</option>
                <option value="bedtime">Bedtime</option>
                <option value="comedy">Comedy</option>
              </select>
            </label>}
            <label>
              <span className="field-label">Selected narration</span>
              <span className="free-model">
                {selectedVoice?.browserVoice
                  ? 'Microsoft/system · playback only'
                  : selectedVoice?.model === 'gemini-tts'
                    ? `Gemini cloud · ${selectedLanguageName} WAV`
                    : `Mithi ${selectedLanguageName} · local WAV`}
              </span>
            </label>
            <label>
              <span className="field-label">Speech language</span>
              <select value={mithiLanguage} onChange={(event) => setMithiLanguage(event.target.value)}>
                {mithiLanguages.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </label>
            {selectedVoice?.model === 'gemini-tts' && (
              <label>
                <span className="field-label">Accent style · best effort</span>
                <select value={accentStyle} onChange={(event) => setAccentStyle(event.target.value)}>
                  {accentStyles.map((accent) => <option key={accent} value={accent}>{accent}</option>)}
                </select>
              </label>
            )}
            <button className="button generate-button" type="submit" disabled={generating || Boolean(previewingVoiceId) || voices.length === 0 || usage?.remaining === 0}>
              {generating
                ? <><span className="button-spinner" aria-hidden="true"></span>{inputMode === 'study' ? 'Analyzing video...' : inputMode === 'story' ? 'Creating story...' : 'Generating narration...'}</>
                : inputMode === 'study' ? 'Create study guide' : inputMode === 'story' ? 'Generate story & narrate' : 'Narrate text'}
              {!generating && <span aria-hidden="true">→</span>}
            </button>
          </div>
          {modelProgress && <p className="model-progress" role="status">{modelProgress}</p>}
        </form>
        {inputMode === 'study' && studyGuide && (
          <section className="study-result" aria-labelledby="study-result-heading">
            <div className="study-result-heading">
              <div>
                <span className="field-label">{studyGuide.title}</span>
                <h3 id="study-result-heading">Your study guide</h3>
              </div>
              <button className="button secondary" type="button" onClick={narrateStudySummary} disabled={generating || Boolean(previewingVoiceId) || usage?.remaining === 0}>
                Listen to summary
              </button>
            </div>
            <h4>Quick summary</h4>
            <p className="study-summary">{studyGuide.summary}</p>
            <h4>Key points</h4>
            <ul className="study-key-points">{studyGuide.keyPoints.map((point, index) => <li key={`${index}-${point}`}>{point}</li>)}</ul>
            <h4>Practice questions</h4>
            <div className="study-questions">
              {studyGuide.questions.map(({ question, answer }, index) => (
                <details key={`${index}-${question}`}>
                  <summary>{question}</summary>
                  <p><b>Answer:</b> {answer}</p>
                </details>
              ))}
            </div>
            <div className="story-actions study-actions">
              <button type="button" onClick={copyStudySummary}>Copy summary</button>
              <button type="button" onClick={downloadStudyGuide}>Download study guide</button>
              {studyActionMessage && <span role="status">{studyActionMessage}</span>}
            </div>
          </section>
        )}
        {inputMode !== 'study' && story && (
          <div className="story-result">
            <label className="field-label" htmlFor="generated-story">Your story <span>{story.length.toLocaleString()} / {usage?.maxCharacters.toLocaleString() || '3,000'}</span></label>
            <textarea id="generated-story" value={story} maxLength={usage?.maxCharacters || 3000} onChange={(event) => updateStory(event.target.value)} />
            <button className="button secondary regenerate-button" type="button" onClick={narrateEditedStory} disabled={generating || Boolean(previewingVoiceId) || usage?.remaining === 0}>
              {generating ? 'Generating narration...' : 'Narrate edited story'}
            </button>
            <div className="story-actions">
              <button type="button" onClick={copyStory}>Copy story</button>
              <button type="button" onClick={downloadStoryText}>Download story .txt</button>
              {storyActionMessage && <span role="status">{storyActionMessage}</span>}
            </div>
          </div>
        )}
        {error && <p className="studio-error" role="alert">{error}</p>}
        {systemSpeechStatus && (
          <div className="free-speech-controls">
            <span>{systemSpeechStatus}</span>
            <button type="button" onClick={pauseOrResumeSystemSpeech}>{systemSpeechStatus === 'Paused' ? 'Resume' : 'Pause'}</button>
            <button type="button" onClick={stopSystemSpeech}>Stop</button>
          </div>
        )}
        {audioUrl && (
          <div className="generated-audio">
            <span>{audioLabel}</span>
            <audio controls src={audioUrl}>Your browser does not support audio playback.</audio>
            <a className="download-link" href={audioUrl} download={`tariani-${audioLabel === 'Study summary' ? 'study-summary' : 'story'}.wav`}>Download narration WAV ↓</a>
          </div>
        )}
      </div>
    </section>
  )
}

function App() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(supabaseConfigured)
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!supabase) return undefined

    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setAuthLoading(false)
      setAuthError('')
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_OUT') setPasswordRecovery(false)
    })

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) setAuthError(error.message)
        setSession(data.session)
        setAuthLoading(false)
      })
      .catch((error) => {
        if (!active) return
        setAuthError(error.message || 'Could not load your sign-in session.')
        setAuthLoading(false)
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  async function signOut() {
    if (!supabase) return
    try {
      const { error } = await supabase.auth.signOut()
      if (error) setAuthError(error.message)
    } catch (error) {
      setAuthError(error.message || 'Could not sign out. Try again.')
    }
  }

  if (authLoading) return <main className="auth-loading" role="status">Loading your secure studio...</main>
  if (!supabaseConfigured) return <AuthPage initialError={authError} />
  if (passwordRecovery) {
    return <AuthPage passwordRecovery onPasswordUpdated={() => setPasswordRecovery(false)} initialError={authError} />
  }
  if (!session) return <AuthPage initialError={authError} />

  return (
    <div className="site">
      <header className="nav-shell">
        <nav className="nav" aria-label="Main navigation">
          <a className="brand" href="#" aria-label="Tariani Voice home">
            <span className="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
            <span>Tariani Voice</span>
          </a>
          <button className="menu-button" type="button" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <span></span><span></span>
          </button>
          <div className={`nav-links ${menuOpen ? 'open' : ''}`}>
            <a href="#studio">Study & story studio</a>
            <a href="#voice-library">Browse voices</a>
            <a href="#how">How it works</a>
          </div>
          <div className="nav-actions">
            <span className="nav-user" title={session.user.email}>{session.user.email}</span>
            <button className="button small secondary auth-signout" type="button" onClick={signOut}>Sign out</button>
          </div>
        </nav>
      </header>

      {authError && <p className="auth-session-error" role="alert">{authError}</p>}
      <main>
        <section className="hero-section">
          <div className="hero-orb orb-one"></div>
          <div className="hero-orb orb-two"></div>
          <div className="hero-copy">
            <div className="announcement"><span>Free demo</span> Stories, study guides, and voices</div>
            <h1>Stories and study.<br /><em>Spoken your way.</em></h1>
            <p>Generate a narrated story with Gemini, or paste a public YouTube link to make a study guide and listen in a voice and accent you choose.</p>
            <div className="hero-actions">
              <a className="button" href="#studio">Create a story</a>
              <a className="button secondary" href="#voice-library">Browse voices</a>
            </div>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <div className="preview-card">
              <div className="preview-header"><span>VOICE PREVIEW</span><span>01</span></div>
              <p>At the edge of the map, a small door appeared where no door had been before...</p>
              <div className="preview-waveform">
                {[18,28,12,35,44,22,52,30,16,40,48,25,36,54,20,42,31,15,46,24,38,50,28,18,33,45,22,39,27].map((height, index) => <i key={index} style={{ height }}></i>)}
              </div>
              <div className="preview-footer"><span>Original story</span><span>Voice narration</span></div>
            </div>
          </div>
        </section>

        <section className="logo-strip" aria-label="What you can do">
          <p>Create, study, and listen in one place</p>
          <div><span>Gemini stories</span><span>YouTube study guides</span><span>Cloud voice narration</span></div>
        </section>

        <SpeechStudio session={session} />

        <section className="steps-section" id="how">
          <div className="eyebrow">How it works</div>
          <h2>From a simple prompt<br />to something you can hear.</h2>
          <div className="steps-grid">
            <article><span>01</span><h3>Choose a mode</h3><p>Generate an original story, read text aloud, or study from a public YouTube link.</p></article>
            <article><span>02</span><h3>Pick a voice and accent</h3><p>Choose a Gemini cloud voice for downloadable audio or a system/local voice already available.</p></article>
            <article><span>03</span><h3>Listen and save</h3><p>Play the narration and download the WAV audio or study guide.</p></article>
          </div>
        </section>

        <section className="cta">
          <h2>Make your next story or study session easier.</h2>
          <p>Gemini access is managed securely by the site owner. Visitors never need their own API key.</p>
          <a className="button" href="#studio">Start creating</a>
        </section>
      </main>

      <footer>
        <a className="brand footer-brand" href="#"><span className="brand-mark"><i></i><i></i><i></i><i></i></span><span>Tariani Voice</span></a>
        <p>Study a source. Hear what matters.</p>
      </footer>
    </div>
  )
}

export default App
