import { Router, Request, Response } from "express";
import { generatePixPayload, generatePixImageBase64 } from "../services/pixService";
import { rateLimit } from "../middlewares/security";

const router = Router();

router.post(
  "/generate",
  rateLimit({ name: "pix-generator", windowMs: 60_000, limit: 20 }),
  async (req: Request, res: Response) => {
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 999999.99) {
      return res.status(400).json({ status: "error", error: "INVALID_AMOUNT" });
    }

    const pixKey = String(process.env.PIX_KEY || "").trim();
    if (!pixKey) {
      return res.status(503).json({ status: "error", error: "PIX_NOT_CONFIGURED" });
    }

    const txId = String(req.body?.txId || `ORC${Date.now().toString().slice(-6)}`).trim();
    if (!/^[A-Za-z0-9]{1,25}$/.test(txId)) {
      return res.status(400).json({ status: "error", error: "INVALID_TXID" });
    }

    const merchantName = String(process.env.PIX_NAME || "SALE IA").trim();
    const merchantCity = String(process.env.PIX_CITY || "POCOS DE CALDAS").trim();
    if (!merchantName || !merchantCity) {
      return res.status(503).json({ status: "error", error: "PIX_RECEIVER_NOT_CONFIGURED" });
    }

    try {
      const pixPayload = generatePixPayload({
        key: pixKey,
        name: merchantName,
        city: merchantCity,
        amount,
        txId,
      });
      const qrCodeBase64 = await generatePixImageBase64(pixPayload);

      return res.status(200).json({
        status: "success",
        data: {
          amount,
          txId,
          pixCode: pixPayload,
          qrCodeBase64,
        },
      });
    } catch {
      return res.status(500).json({ status: "error", error: "PIX_GENERATION_FAILED" });
    }
  }
);

export default router;
