import { Router } from 'express';
import { db } from '../config/db.js';

const router = Router();

// Liveness: proves the API process can serve requests. It intentionally does not
// depend on PostgreSQL, so orchestration can distinguish process health from DB readiness.
router.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'canteen-erp-api',
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});

// Readiness: lightweight PostgreSQL check only. Never return connection strings,
// hosts, database names, PostgreSQL errors, SQL text, or other infrastructure details.
router.get('/ready', async (req, res) => {
  try {
    await db.$queryRaw`SELECT 1`;
    return res.json({ success: true, status: 'ready' });
  } catch (error) {
    req.log?.error({ code: error.code }, 'Readiness database check failed');
    return res.status(503).json({ success: false, status: 'not-ready' });
  }
});

export default router;
