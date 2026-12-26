import { Router } from 'express';
import { adminAuthorization } from '../../middlewares/security';
import * as c from './blogFactory.controller';
const router = Router();

// Health is intentionally public and returns only module readiness metadata.
router.get('/health', c.health);

// All operational and content-management endpoints require admin authorization.
router.use(adminAuthorization);
router.get('/status', c.status);
router.post('/research', c.research);
router.post('/run-cycle', c.runCycle);
router.post('/topics/:id/generate', c.generateArticle);
router.get('/topics', c.topics);
router.get('/articles', c.articles);
router.post('/articles/draft', c.createDraft);
router.patch('/articles/:id', c.updateDraft);
router.post('/articles/:id/approve', c.approveArticle);
router.post('/articles/:id/publish', c.publish);
router.post('/articles/:id/publish-live', c.publishLive);
export default router;
