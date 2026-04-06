const { Router } = require('express')
const { getWatchoPlans } = require('../controllers/watchoController')
const { asyncWrap } = require('../middleware/errorHandler')

const router = Router()

// GET /api/watcho-plans
router.get('/', asyncWrap(getWatchoPlans))

module.exports = router
