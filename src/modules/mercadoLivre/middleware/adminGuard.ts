import { Request, Response, NextFunction } from 'express';
import { adminSecretMatches, timingSafeSecret } from '../../../middlewares/security';

export function mercadoLivreAdminGuard(req: Request, res: Response, next: NextFunction) {
  const valid = timingSafeSecret(process.env.MERCADO_LIVRE_ADMIN_KEY, req.header('x-mercado-livre-admin-key')) || adminSecretMatches(req);
  if (!valid) {
    return res.status(401).json({
      success: false,
      error: 'MERCADO_LIVRE_ADMIN_UNAUTHORIZED',
      requestId: (req as any).requestId,
    });
  }

  return next();
}
