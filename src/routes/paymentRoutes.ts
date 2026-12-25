import { Router, Request, Response } from "express";
import { paymentService } from "../services/paymentService";
import { rateLimit, timingSafeSecret } from "../middlewares/security";

const router = Router();

function paymentWebhookGuard(req: Request, res: Response, next: import("express").NextFunction) {
  if (!timingSafeSecret(process.env.PAYMENT_WEBHOOK_SECRET, req.header("x-payment-webhook-secret"))) {
    return res.status(401).json({ success: false, error: "PAYMENT_WEBHOOK_UNAUTHORIZED" });
  }
  return next();
}

/**
 * Webhook genérico de confirmação de pagamento.
 *
 * O formato é propositalmente simples para permitir
 * integração posterior com o gateway escolhido.
 */
router.post("/webhook", rateLimit({ name: "payment-webhook", windowMs: 60_000, limit: 500 }), paymentWebhookGuard, async (req: Request, res: Response) => {
  try {

    const body = req.body || {};

    const orderId = body.orderId;
    const transactionId = body.transactionId;
    const amount = Number(body.amount);
    const provider = body.provider || "MANUAL";

    const payment = await paymentService.confirmPayment({
      orderId,
      transactionId,
      amount,
      provider
    });

    const { idempotent, ...paymentRecord } = payment as any;
    return res.status(200).json({
      success: true,
      idempotent: Boolean(idempotent),
      payment: paymentRecord
    });

  } catch (error: any) {

    const code = error instanceof Error ? error.message.slice(0, 80) : "PAYMENT_WEBHOOK_PROCESSING_FAILED";
    console.error("[PAYMENT WEBHOOK] Processing failed", {
      requestId: (req as any).requestId,
      code,
    });

    return res.status(400).json({
      success: false,
      error: code
    });
  }
});

export default router;
