import { Router } from 'express';
import { adminAuthorization } from '../middlewares/security';
import { shopeeAffiliateController } from '../controllers/shopeeAffiliateController';

const router = Router();
router.use(adminAuthorization);
router.get('/status', shopeeAffiliateController.status);
router.post('/search', shopeeAffiliateController.search);
router.post('/import', shopeeAffiliateController.import);
export default router;
