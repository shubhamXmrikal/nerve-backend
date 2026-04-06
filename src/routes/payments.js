const { Router } = require('express')
const { getPaymentHistory } = require('../controllers/paymentsController')
const { asyncWrap } = require('../middleware/errorHandler')

const router = Router()

// GET /api/payments/:vcNo
router.get('/:vcNo', asyncWrap(getPaymentHistory))

module.exports = router
