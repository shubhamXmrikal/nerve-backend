const { Router } = require('express');
const { queryAgent } = require('../controllers/agentController');

const router = Router();

// POST /api/agent/query — SSE stream of Agent SDK responses
router.post('/query', queryAgent);

module.exports = router;
