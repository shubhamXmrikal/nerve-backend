// Centralised error handler — mount last in Express
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  const agentId = req.headers['x-agent-id'] || req.query.agentId || 'unknown'
  console.error(`[NERVE] [agent:${agentId}] ${req.method} ${req.path} —`, err.message)

  const code    = err.code || 'INTERNAL_ERROR'
  const status  = STATUS_MAP[code] || 500

  res.status(status).json({
    success: false,
    error:   err.message || 'An unexpected error occurred',
    code,
  })
}

const STATUS_MAP = {
  VALIDATION_ERROR: 400,
  NOT_FOUND:        404,
  DB_UNAVAILABLE:   503,
  SP_ERROR:         500,
  INTERNAL_ERROR:   500,
}

// Wraps async route handlers so thrown errors reach errorHandler
function asyncWrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
}

module.exports = { errorHandler, asyncWrap }
