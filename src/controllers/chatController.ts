import { Request, Response } from "express";
import { handleIncomingMessage } from "../services/leadService";

export async function handleChat(req: Request, res: Response) {
  const rawPhone = typeof req.body?.phone === "string" ? req.body.phone : "";
  const phone = rawPhone.replace(/\D/g, "");
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

  if (!/^\d{8,15}$/.test(phone) || !message || message.length > 2000) {
    return res.status(400).json({
      status: "error",
      error: "INVALID_CHAT_INPUT",
      message: "Informe um telefone válido e uma mensagem de até 2.000 caracteres.",
    });
  }

  try {
    const result = await handleIncomingMessage(phone, message);
    // Never return the full CRM lead record from this public endpoint.
    return res.json({
      status: result.status,
      reply: result.reply,
      requiresHuman: result.requiresHuman,
      intent: result.intent,
    });
  } catch {
    return res.status(500).json({
      status: "error",
      error: "CHAT_PROCESSING_FAILED",
    });
  }
}

export const chat = handleChat;
