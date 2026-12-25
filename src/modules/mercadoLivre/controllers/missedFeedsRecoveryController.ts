import { Request, Response } from 'express';
import { mercadoLivreMissedFeedsRecoveryService } from '../services/missedFeedsRecoveryService';

const CLIENT_ERRORS = new Set([
  'ACCOUNT_ID_REQUIRED',
  'MISSED_FEED_TOPIC_UNSUPPORTED',
  'MISSED_FEED_SITE_ID_REQUIRED',
  'ACCOUNT_USER_ID_INVALID',
]);

export async function recoverMissedFeeds(req: Request, res: Response) {
  try {
    const result = await mercadoLivreMissedFeedsRecoveryService.recover({
      accountId: typeof req.body?.accountId === 'string' ? req.body.accountId : '',
      topic: req.body?.topic,
      siteId: req.body?.siteId,
      offset: req.body?.offset,
      limit: req.body?.limit,
    } as any);

    return res.status(200).json({ success: true, ...result });
  } catch (error: any) {
    const code = error instanceof Error ? error.message : 'MISSED_FEEDS_RECOVERY_FAILED';
    if (code === 'MERCADO_LIVRE_APP_ID_REQUIRED') {
      return res.status(503).json({ success: false, error: code });
    }
    if (code === 'ACCOUNT_NOT_ACTIVE') {
      return res.status(404).json({ success: false, error: code });
    }
    if (CLIENT_ERRORS.has(code)) {
      return res.status(400).json({ success: false, error: code });
    }
    console.error('[MercadoLivreMissedFeeds] recovery failed', {
      requestId: (req as any).requestId,
      code: code.slice(0, 80),
    });
    return res.status(502).json({ success: false, error: 'MISSED_FEEDS_RECOVERY_FAILED' });
  }
}
