import { Router } from 'express';
import { affiliateController } from '../controllers/affiliateController';
import { rateLimit } from '../middlewares/security';

const router = Router();
router.get('/:code', rateLimit({ name: 'affiliate-public-redirect', windowMs: 60_000, limit: 120 }), affiliateController.redirect);
export default router;
