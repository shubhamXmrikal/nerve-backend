const express = require('express')
const router  = express.Router()
const { synthesize } = require('../controllers/ttsController')

// POST /api/tts/gemini  — proxy Gemini TTS request
router.post('/gemini', synthesize)

module.exports = router
