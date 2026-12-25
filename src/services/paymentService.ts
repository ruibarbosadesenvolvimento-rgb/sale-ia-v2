import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export interface ConfirmPaymentInput {
  orderId: string;
  transactionId: string;
  amount: number;
  provider?: string;
}

function samePayment(existing: any, input: ConfirmPaymentInput): boolean {
  const expectedProvider = typeof input.provider === 'string' && input.provider.trim()
    ? input.provider.trim().slice(0, 40)
    : 'MANUAL';
  return existing.orderId === input.orderId &&
    existing.provider === expectedProvider &&
    Math.abs(Number(existing.amount) - Number(input.amount)) <= 0.01;
}

function isTransactionIdConflict(error: any): boolean {
  if (error?.code !== "P2002") return false;
  const target = error?.meta?.target;
  const targetText = Array.isArray(target) ? target.join(",") : String(target || "");
  return targetText.toLowerCase().includes("transactionid") ||
    targetText.toLowerCase().includes("payment_transactionid_key");
}

export class PaymentService {
  /**
   * Confirma pagamento de forma idempotente e atômica.
   * A mesma transactionId só pode liquidar o mesmo pedido/valor uma vez.
   * Um pedido já pago não pode gerar uma segunda venda por outra transação.
   */
  async confirmPayment(input: ConfirmPaymentInput) {
    const orderId = typeof input.orderId === "string" ? input.orderId.trim() : "";
    const transactionId = typeof input.transactionId === "string" ? input.transactionId.trim() : "";
    const amount = Number(input.amount);
    const provider = typeof input.provider === "string" && input.provider.trim()
      ? input.provider.trim().slice(0, 40)
      : "MANUAL";

    if (!orderId || orderId.length > 128) {
      throw new Error("orderId é obrigatório e deve ser válido.");
    }
    if (!transactionId || transactionId.length > 200) {
      throw new Error("transactionId é obrigatório e deve ser válido.");
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999) {
      throw new Error("Valor do pagamento inválido.");
    }

    const existingPayment = await prisma.payment.findUnique({
      where: { transactionId },
    });
    if (existingPayment) {
      if (!samePayment(existingPayment, { ...input, orderId, transactionId, amount, provider })) {
        throw new Error("TRANSACTION_ID_CONFLICT");
      }
      return { ...existingPayment, idempotent: true };
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { lead: true },
    });
    if (!order) {
      throw new Error(`Pedido ${orderId} não encontrado.`);
    }
    if (Math.abs(Number(order.totalValue) - amount) > 0.01) {
      throw new Error(
        `Valor do pagamento (R$ ${amount.toFixed(2)}) não corresponde ao valor do pedido (R$ ${Number(order.totalValue).toFixed(2)}).`
      );
    }
    if (order.status === "PAID") {
      throw new Error("ORDER_ALREADY_PAID");
    }

    try {
      const payment = await prisma.$transaction(async (tx) => {
        const createdPayment = await tx.payment.create({
          data: {
            leadId: order.leadId,
            orderId: order.id,
            quoteId: order.quoteId,
            amount,
            status: "COMPLETED",
            provider,
            transactionId,
            paidAt: new Date(),
          },
        });

        // Conditional update serializes competing transaction IDs for the same order.
        const updatedOrder = await tx.order.updateMany({
          where: { id: order.id, status: { not: "PAID" } },
          data: { status: "PAID" },
        });
        if (updatedOrder.count !== 1) {
          throw new Error("ORDER_ALREADY_PAID");
        }

        await tx.lead.update({
          where: { id: order.leadId },
          data: { stage: "PEDIDO_CONFIRMADO" },
        });

        await tx.sale.create({
          data: {
            leadId: order.leadId,
            value: amount,
            status: "COMPLETED",
          },
        });

        return createdPayment;
      });

      return { ...payment, idempotent: false };
    } catch (error: any) {
      if (isTransactionIdConflict(error)) {
        const racedPayment = await prisma.payment.findUnique({
          where: { transactionId },
        });
        if (racedPayment && samePayment(racedPayment, { ...input, orderId, transactionId, amount, provider })) {
          return { ...racedPayment, idempotent: true };
        }
        if (racedPayment) throw new Error("TRANSACTION_ID_CONFLICT");
      }
      throw error;
    }
  }
}

export const paymentService = new PaymentService();
