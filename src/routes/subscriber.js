const { Router } = require('express')
const { loadSubscriber, getSubscriberByVc, getUpgradeOptions } = require('../controllers/subscriberController')
const { asyncWrap } = require('../middleware/errorHandler')

const router = Router()

// POST /api/subscriber/load — search by V/M/S
router.post('/load', asyncWrap(loadSubscriber))

// GET /api/subscriber/:vcNo — convenience shorthand for VC lookup
router.get('/:vcNo/upgrade-options', asyncWrap(getUpgradeOptions))
router.get('/:vcNo', asyncWrap(getSubscriberByVc))

module.exports = router
