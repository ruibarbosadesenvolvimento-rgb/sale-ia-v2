import express from "express";
import request from "supertest";

jest.mock("../src/services/leadService", () => ({
  handleIncomingMessage: jest.fn(),
}));

import { handleIncomingMessage } from "../src/services/leadService";
import { chat } from "../src/controllers/chatController";

const app = express();
app.use(express.json());
app.post("/chat", chat);

describe("public chat privacy and input validation", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns only chat-safe fields and never exposes the CRM lead record", async () => {
    (handleIncomingMessage as jest.Mock).mockResolvedValue({
      phone: "5511999999999",
      lead: {
        id: "lead-private",
        phone: "5511999999999",
        email: "private@example.com",
        name: "Customer private name",
        status: "NEW_LEAD",
      },
      reply: "Mensagem recebida com sucesso!",
      requiresHuman: false,
      intent: "GENERAL_INQUIRY",
      status: "PROCESSED",
    });

    const response = await request(app).post("/chat").send({
      phone: "+55 (11) 99999-9999",
      message: "Olá",
    });

    expect(handleIncomingMessage).toHaveBeenCalledWith("5511999999999", "Olá");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "PROCESSED",
      reply: "Mensagem recebida com sucesso!",
      requiresHuman: false,
      intent: "GENERAL_INQUIRY",
    });
    expect(JSON.stringify(response.body)).not.toContain("private@example.com");
    expect(JSON.stringify(response.body)).not.toContain("lead-private");
  });

  it("rejects malformed phone numbers and empty or oversized messages", async () => {
    const invalidPhone = await request(app).post("/chat").send({ phone: "abc", message: "Olá" });
    const emptyMessage = await request(app).post("/chat").send({ phone: "5511999999999", message: "   " });
    const longMessage = await request(app).post("/chat").send({ phone: "5511999999999", message: "x".repeat(2001) });

    expect(invalidPhone.status).toBe(400);
    expect(emptyMessage.status).toBe(400);
    expect(longMessage.status).toBe(400);
    expect(handleIncomingMessage).not.toHaveBeenCalled();
  });

  it("returns a generic error without exposing internal exception details", async () => {
    (handleIncomingMessage as jest.Mock).mockRejectedValue(new Error("database credentials leaked"));

    const response = await request(app).post("/chat").send({
      phone: "5511999999999",
      message: "Olá",
    });

    expect(response.status).toBe(500);
    expect(response.body.error).toBe("CHAT_PROCESSING_FAILED");
    expect(JSON.stringify(response.body)).not.toContain("database credentials");
  });
});
