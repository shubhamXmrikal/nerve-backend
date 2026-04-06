/**
 * Gemini TTS Controller
 * ─────────────────────
 * Proxies text-to-speech requests to Google's Gemini 2.5 Flash TTS API.
 * The frontend sends { text, voiceName?, languageCode? } and receives audio/wav bytes.
 *
 * Gemini TTS returns raw PCM (audio/L16;rate=24000) which browsers cannot play
 * directly. This controller wraps the PCM data in a WAV header so the browser's
 * <audio> element can play it natively.
 *
 * Why proxy through backend?
 *   - Keeps Gemini API key out of the browser
 *   - Avoids CORS issues with Google endpoints
 *   - Converts raw PCM → WAV for browser playback
 *   - Single place to swap TTS providers later
 */

const GEMINI_TTS_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent'

// Available Gemini TTS voices (good for Hindi/Hinglish):
//   Kore   — warm female, natural Hindi pronunciation
//   Puck   — friendly male, clear articulation
//   Charon — calm female, professional tone
//   Fenrir — confident male voice
//   Aoede  — expressive female, good for conversational

/**
 * Wrap raw PCM (16-bit LE mono) in a WAV container so browsers can play it.
 * @param {Buffer} pcmBuffer  Raw PCM bytes
 * @param {number} sampleRate Sample rate (Gemini default: 24000)
 * @param {number} channels   Number of channels (1 = mono)
 * @param {number} bitDepth   Bits per sample (16)
 * @returns {Buffer} Complete WAV file
 */
function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitDepth = 16) {
  const byteRate    = sampleRate * channels * (bitDepth / 8)
  const blockAlign  = channels * (bitDepth / 8)
  const dataSize    = pcmBuffer.length
  const headerSize  = 44
  const fileSize    = headerSize + dataSize

  const wav = Buffer.alloc(fileSize)

  // RIFF header
  wav.write('RIFF', 0)
  wav.writeUInt32LE(fileSize - 8, 4)       // file size minus RIFF header
  wav.write('WAVE', 8)

  // fmt  sub-chunk
  wav.write('fmt ', 12)
  wav.writeUInt32LE(16, 16)                // sub-chunk size (PCM = 16)
  wav.writeUInt16LE(1, 20)                 // audio format (1 = PCM)
  wav.writeUInt16LE(channels, 22)
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(byteRate, 28)
  wav.writeUInt16LE(blockAlign, 32)
  wav.writeUInt16LE(bitDepth, 34)

  // data sub-chunk
  wav.write('data', 36)
  wav.writeUInt32LE(dataSize, 40)
  pcmBuffer.copy(wav, headerSize)

  return wav
}

/**
 * Parse sample rate from Gemini's mimeType string.
 * e.g. "audio/L16;rate=24000" → 24000
 */
function parseSampleRate(mimeType) {
  const match = (mimeType || '').match(/rate=(\d+)/i)
  return match ? parseInt(match[1], 10) : 24000
}

async function synthesize(req, res) {
  const { text, voiceName, languageCode } = req.body

  if (!text || typeof text !== 'string' || text.trim() === '') {
    return res.status(400).json({ success: false, error: 'text is required' })
  }

  const apiKey = req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY
  if (!apiKey) {
    return res.status(401).json({
      success: false,
      error: 'Gemini API key not provided. Send via x-gemini-key header or set GEMINI_API_KEY env var.',
    })
  }

  try {
    const url = `${GEMINI_TTS_URL}?key=${apiKey}`

    const body = {
      contents: [
        {
          parts: [{ text: text.slice(0, 5000) }],
        },
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voiceName || 'Aoede',   // Expressive female — natural for Hinglish conversation
            },
          },
        },
      },
    }

    console.log(`[TTS] Synthesizing ${text.length} chars with voice="${voiceName || 'Aoede'}"`)

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}))
      const errMsg  = errData?.error?.message || `Gemini API returned ${response.status}`
      console.error('[TTS] Gemini error:', errMsg)
      return res.status(response.status).json({ success: false, error: errMsg })
    }

    const data = await response.json()

    // Extract base64 audio from Gemini response
    const audioPart = data?.candidates?.[0]?.content?.parts?.find(p => p.inlineData)
    if (!audioPart) {
      console.error('[TTS] No audio part in response:', JSON.stringify(data?.candidates?.[0]?.content?.parts?.map(p => Object.keys(p))))
      return res.status(502).json({ success: false, error: 'No audio in Gemini response' })
    }

    const { mimeType, data: audioBase64 } = audioPart.inlineData
    const pcmBuffer = Buffer.from(audioBase64, 'base64')
    console.log(`[TTS] Gemini returned: ${pcmBuffer.length} bytes, mime=${mimeType}`)

    // Gemini returns raw PCM (audio/L16) — wrap in WAV header for browser playback
    let outputBuffer, outputMime
    if (mimeType && mimeType.startsWith('audio/L16')) {
      const sampleRate = parseSampleRate(mimeType)
      outputBuffer = pcmToWav(pcmBuffer, sampleRate)
      outputMime   = 'audio/wav'
      console.log(`[TTS] Converted PCM→WAV: ${outputBuffer.length} bytes @ ${sampleRate}Hz`)
    } else {
      // Already a browser-playable format (mp3, wav, ogg, etc.)
      outputBuffer = pcmBuffer
      outputMime   = mimeType || 'audio/wav'
    }

    res.set({
      'Content-Type': outputMime,
      'Content-Length': outputBuffer.length,
      'Cache-Control': 'no-store',
    })
    res.send(outputBuffer)
  } catch (err) {
    console.error('[TTS] Synthesis error:', err.message)
    res.status(500).json({ success: false, error: err.message })
  }
}

module.exports = { synthesize }
