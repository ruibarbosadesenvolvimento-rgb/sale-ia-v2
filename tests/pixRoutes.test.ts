import express from "express";
import request from "supertest";

jest.mock("../src/services/pixService", () => ({
  generatePixPayload: jest.fn(() => "000201PIX-TEST"),
  generatePixImageBase64: jest.fn(async () => "data:image/png;base64,cGl4"),
}));

import { generatePixPayload, generatePixImageBase64 } from "../src/services/pixService";
import pixRoutes from "../src/routes/pixRoutes";

const app = express();
app.use(express.json());
app.use("/api/pix", pixRoutes);

describe("PIX generator receiver security", () => {
  const previous = {
    key: process.env.PIX_KEY,
    name: process.env.PIX_NAME,
    city: process.env.PIX_CITY,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.PIX_KEY = "merchant@example.com";
    process.env.PIX_NAME = "SALE IA";
    process.env.PIX_CITY = "POCOS DE CALDAS";
  });

  afterAll(() => {
    if (previous.key === undefined) delete process.env.PIX_KEY;
    else process.env.PIX_KEY = previous.key;
    if (previous.name === undefined) delete process.env.PIX_NAME;
    else process.env.PIX_NAME = previous.name;
    if (previous.city === undefined) delete process.env.PIX_CITY;
    else process.env.PIX_CITY = previous.city;
  });

  it("rejects generation when the merchant PIX key is not configured", async () => {
    delete process.env.PIX_KEY;
    const response = await request(app).post("/api/pix/generate").send({ amount: 50 });
    expect(response.status).toBe(503);
    expect(response.body.error).toBe("PIX_NOT_CONFIGURED");
    expect(generatePixPayload).not.toHaveBeenCalled();
  });

  it("uses only the configured receiver and ignores caller-supplied receiver fields", async () => {
    const response = await request(app).post("/api/pix/generate").send({
      amount: 50,
      key: "attacker@example.com",
      name: "ATTACKER",
      city: "OTHER CITY",
      txId: "ORDER123",
    });

    expect(response.status).toBe(200);
    expect(generatePixPayload).toHaveBeenCalledWith({
      key: "merchant@example.com",
      name: "SALE IA",
      city: "POCOS DE CALDAS",
      amount: 50,
      txId: "ORDER123",
    });
    expect(generatePixImageBase64).toHaveBeenCalledWith("000201PIX-TEST");
    expect(response.body.data.txId).toBe("ORDER123");
  });

  it("rejects invalid, non-finite and excessive amounts", async () => {
    for (const amount of [0, -1, "not-a-number", 1000000]) {
      const response = await request(app).post("/api/pix/generate").send({ amount });
      expect(response.status).toBe(400);
      expect(response.body.error).toBe("INVALID_AMOUNT");
    }
    expect(generatePixPayload).not.toHaveBeenCalled();
  });

  it("rejects invalid transaction identifiers", async () => {
    const response = await request(app).post("/api/pix/generate").send({
      amount: 25,
      txId: "INVALID TXID!",
    });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("INVALID_TXID");
    expect(generatePixPayload).not.toHaveBeenCalled();
  });
});
