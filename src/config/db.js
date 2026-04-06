const sql = require('mssql')

const dbConfig = {
  server:   process.env.DB_SERVER   || 'localhost',
  port:     parseInt(process.env.DB_PORT || '1433', 10),
  database: process.env.DB_DATABASE || '',
  user:     process.env.DB_USER     || '',
  password: process.env.DB_PASSWORD || '',
  options: {
    encrypt:              process.env.DB_ENCRYPT            === 'true',
    trustServerCertificate: process.env.DB_TRUST_SERVER_CERT !== 'false',
    enableArithAbort:     true,
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
  connectionTimeout: parseInt(process.env.DB_CONNECTION_TIMEOUT || '30000', 10),
  requestTimeout:    parseInt(process.env.DB_REQUEST_TIMEOUT    || '30000', 10),
}

let pool = null

async function getPool() {
  if (pool && pool.connected) return pool
  pool = await sql.connect(dbConfig)
  return pool
}

async function checkDbHealth() {
  try {
    const p = await getPool()
    await p.request().query('SELECT 1 AS ok')
    return { connected: true }
  } catch (err) {
    return { connected: false, error: err.message }
  }
}

async function closePool() {
  if (pool) {
    await pool.close()
    pool = null
  }
}

module.exports = { sql, getPool, checkDbHealth, closePool }
