import { Request, Response } from "express";
import { prisma } from "../db";

export function healthLive(_req: Request, res: Response) {
  return res.status(200).json({
    status: "ok",
    service: "SALE-IA-V2",
    timestamp: new Date().toISOString(),
  });
}

export async function healthReady(_req: Request, res: Response) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({
      status: "ready",
      service: "SALE-IA-V2",
      checks: { database: "ok" },
      timestamp: new Date().toISOString(),
    });
  } catch {
    return res.status(503).json({
      status: "not_ready",
      service: "SALE-IA-V2",
      checks: { database: "unavailable" },
      timestamp: new Date().toISOString(),
    });
  }
}
