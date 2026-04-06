require('dotenv').config()

const express  = require('express')
const helmet   = require('helmet')
const morgan   = require('morgan')
const cors     = require('cors')

const { checkDbHealth, closePool } = require('./src/config/db')
const { errorHandler }             = require('./src/middleware/errorHandler')

const subscriberRoutes = require('./src/routes/subscriber')
const paymentsRoutes   = require('./src/routes/payments')
const watchoRoutes     = require('./src/routes/watcho')
const ttsRoutes        = require('./src/routes/tts')
const agentRoutes      = require('./src/routes/agent')

const app  = express()
const PORT = process.env.PORT || 3001

// ── Security & logging ────────────────────────────────────────────────────────
app.use(helmet())
app.use(morgan('dev'))

// ── CORS ──────────────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:3000')
  .split(',')
  .map(o => o.trim())

app.use(cors({
  origin: (origin, cb) => {
    // Allow requests with no origin (curl, Postman, same-origin)
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true)
    cb(new Error(`CORS: origin ${origin} not allowed`))
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'x-agent-id', 'x-gemini-key'],
}))

app.use(express.json())

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/health', async (req, res) => {
  const db = await checkDbHealth()
  res.status(db.connected ? 200 : 503).json({
    status:    db.connected ? 'ok' : 'degraded',
    db:        db.connected ? 'connected' : 'unavailable',
    dbError:   db.error || undefined,
    timestamp: new Date().toISOString(),
  })
})

// ── Temp: list databases (remove after finding correct DB_DATABASE) ───────────
app.get('/debug/databases', async (req, res) => {
  try {
    const { getPool } = require('./src/config/db')
    const pool = await getPool()
    const result = await pool.request().query('SELECT name FROM sys.databases ORDER BY name')
    res.json({ databases: result.recordset.map(r => r.name) })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── API routes ────────────────────────────────────────────────────────────────
app.use('/api/subscriber',   subscriberRoutes)
app.use('/api/payments',     paymentsRoutes)
app.use('/api/watcho-plans', watchoRoutes)
app.use('/api/tts',          ttsRoutes)
app.use('/api/agent',        agentRoutes)

// ── 404 catch-all ─────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ success: false, error: `Route not found: ${req.method} ${req.path}` })
})

// ── Centralised error handler (must be last) ──────────────────────────────────
app.use(errorHandler)

// ── Start server ──────────────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[NERVE] Backend running on http://localhost:${PORT}`)
  console.log(`[NERVE] Checking DB connection...`)
  const db = await checkDbHealth()
  if (db.connected) {
    console.log(`[NERVE] ✓ DB connected — ${process.env.DB_DATABASE}@${process.env.DB_SERVER}:${process.env.DB_PORT}`)
  } else {
    console.error(`[NERVE] ✗ DB connection FAILED — ${db.error}`)
  }
})

// ── Graceful shutdown ─────────────────────────────────────────────────────────
process.on('SIGTERM', async () => {
  console.log('[NERVE] SIGTERM received — closing DB pool')
  await closePool()
  process.exit(0)
})

process.on('SIGINT', async () => {
  console.log('[NERVE] SIGINT received — closing DB pool')
  await closePool()
  process.exit(0)
})
