const { getPool, sql } = require('../config/db')

// ── Helper: map a DB row → clean subscriber object ───────────────────────────
function mapSubscriber(row) {
  return {
    vcNo:            row.vcno        || row.VCNo        || '',
    smsId:           row.smsid       || row.SMSId       || '',
    name:            row.Name        || row.name        || '',
    mobile:          row.mobileno    || row.MobileNo    || '',
    email:           row.Email       || row.email       || '',
    address:         row.Address     || row.address     || '',
    status:          row.status      || row.Status      || '',
    flActive:        row.flActive    || row.FlActive    || '',
    dunningStatus:   row.DunningStatus  || row.dunningstatus  || '',
    lastRechargeDate: row.LastRechargeDate || row.lastrechargedate || null,
    lastRechargeAmt:  row.LastRechargeAmt  || row.lastrechargeamt  || 0,
    ncfAmt:          row.NCFAmt      || row.ncfamt      || 0,
    contentPrice:    row.ContentPrice || row.contentprice || 0,
    fmr:             row.FMR         || row.fmr         || 0,
    stbModel:        row.STBModel    || row.stbmodel    || '',
    stbBrand:        row.STBBrand    || row.stbbrand    || '',
    schemeId:        row.SchemeId    || row.schemeid    || '',
    payTermRowId:    row.PayTermRowId || row.paytermrowid || '',
    modeOfPayment:   row.ModeOfPayment || row.modeofpayment || '',
    primaryLanguage: row.PrimaryLanguage || row.primarylanguage || '',
    tags:            row.Tags        || row.tags        || '',
    lastPayment:     null,
  }
}

// ── POST /api/subscriber/load ─────────────────────────────────────────────────
async function loadSubscriber(req, res, next) {
  try {
    const { searchType, searchBy, agentId, ztRowId } = req.body

    if (!searchType || !searchBy) {
      const err = new Error('searchType and searchBy are required')
      err.code  = 'VALIDATION_ERROR'
      throw err
    }

    const validTypes = ['V', 'M', 'S']
    if (!validTypes.includes(searchType.toUpperCase())) {
      const err = new Error(`searchType must be one of: ${validTypes.join(', ')}`)
      err.code  = 'VALIDATION_ERROR'
      throw err
    }

    const pool    = await getPool()
    const request = pool.request()
    request.input('searchBy', sql.NVarChar(100), searchBy.trim())

    let query
    switch (searchType.toUpperCase()) {
      case 'V': // VC Number
        query = `SELECT TOP 1 * FROM dbo.SubscriberMaster WHERE vcno = @searchBy`
        break
      case 'M': // Mobile
        query = `SELECT TOP 1 * FROM dbo.SubscriberMaster WHERE mobileno = @searchBy`
        break
      case 'S': // SMSID
        query = `SELECT TOP 1 * FROM dbo.SubscriberMaster WHERE smsid = @searchBy`
        break
    }

    const result = await request.query(query)

    if (!result.recordset || result.recordset.length === 0) {
      const err = new Error(`Subscriber not found for ${searchType}:${searchBy}`)
      err.code  = 'NOT_FOUND'
      throw err
    }

    const subscriber = mapSubscriber(result.recordset[0])

    // Try fetching last payment from SubscriberFinancialMaster (optional table)
    try {
      const payReq = pool.request()
      payReq.input('vcNo', sql.NVarChar(50), subscriber.vcNo)
      const payResult = await payReq.query(
        `SELECT TOP 1 * FROM dbo.SubscriberFinancialMaster WHERE vcno = @vcNo ORDER BY TransactionDate DESC`
      )
      if (payResult.recordset && payResult.recordset.length > 0) {
        subscriber.lastPayment = payResult.recordset[0]
      }
    } catch {
      // SubscriberFinancialMaster may not exist — non-fatal
    }

    return res.json({ success: true, subscriber })
  } catch (err) {
    if (!err.code) err.code = 'SP_ERROR'
    next(err)
  }
}

// ── GET /api/subscriber/:vcNo ─────────────────────────────────────────────────
async function getSubscriberByVc(req, res, next) {
  req.body = {
    searchType: 'V',
    searchBy:   req.params.vcNo,
    agentId:    req.query.agentId || req.headers['x-agent-id'],
  }
  return loadSubscriber(req, res, next)
}

// ── GET /api/subscriber/:vcNo/upgrade-options ─────────────────────────────────
async function getUpgradeOptions(req, res, next) {
  const FALLBACK_OPTIONS = [
    {
      id:           'SD_BASIC',
      name:         'SD Basic',
      price:        199,
      channels:     150,
      recommended:  false,
      description:  'Standard Definition — all basic channels',
    },
    {
      id:           'HD_SPORTS',
      name:         'HD Sports',
      price:        349,
      channels:     230,
      recommended:  true,
      description:  'HD channels + all major sports',
    },
    {
      id:           'HD_PREMIUM',
      name:         'HD Premium',
      price:        499,
      channels:     350,
      recommended:  false,
      description:  'Full HD + premium Hindi & English entertainment',
    },
  ]

  try {
    const pool    = await getPool()
    const request = pool.request()
    request.input('vcNo', sql.NVarChar(50), req.params.vcNo.trim())

    const result = await request.query(
      `SELECT * FROM dbo.packageupgradematrix WHERE vcno = @vcNo OR vcno IS NULL ORDER BY price ASC`
    )

    if (result.recordset && result.recordset.length > 0) {
      const options = result.recordset.map((row, i) => ({
        id:          row.PackCode    || row.packcode    || `PACK_${i}`,
        name:        row.PackName    || row.packname    || `Pack ${i + 1}`,
        price:       row.Price       || row.price       || 0,
        channels:    row.ChannelCount || row.channelcount || 0,
        recommended: row.IsRecommended === 1 || row.isrecommended === 1 || false,
        description: row.Description || row.description || '',
      }))
      return res.json({ success: true, options })
    }

    // No rows found — return fallback
    return res.json({ success: true, options: FALLBACK_OPTIONS, source: 'fallback' })
  } catch {
    // Query failed (table may not exist) — return fallback silently
    return res.json({ success: true, options: FALLBACK_OPTIONS, source: 'fallback' })
  }
}

module.exports = { loadSubscriber, getSubscriberByVc, getUpgradeOptions }
