const { getPool } = require('../config/db')

// ── GET /api/watcho-plans ─────────────────────────────────────────────────────
async function getWatchoPlans(req, res, next) {
  try {
    const pool    = await getPool()
    const request = pool.request()

    const result = await request.query(`
      SELECT RowId, PackageRowID, PackageName, monthlyPrice, AnnualPrice, AnnualDiscount, CampaignName
      FROM SMSdth2003.dbo.WatchoAnnualPrice
    `)

    if (!result.recordset || result.recordset.length === 0) {
      return res.json({ success: true, plans: [] })
    }

    // Deduplicate by PackageName (keep first occurrence)
    const seen = new Set()
    const plans = result.recordset
      .filter((row) => {
        const key = (row.PackageName || '').toLowerCase().trim()
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .map((row) => ({
        rowId:           row.RowId,
        packageRowId:    row.PackageRowID,
        name:            row.PackageName    || '',
        monthlyPrice:    row.monthlyPrice   || 0,
        annualPrice:     row.AnnualPrice    || 0,
        annualDiscount:  row.AnnualDiscount || 0,
        campaignName:    row.CampaignName   || '',
      }))

    return res.json({ success: true, plans })
  } catch (err) {
    if (!err.code) err.code = 'SP_ERROR'
    next(err)
  }
}

module.exports = { getWatchoPlans }
