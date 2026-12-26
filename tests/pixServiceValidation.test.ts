import { generatePixPayload, generatePixImageBase64 } from "../src/services/pixService";

describe("PIX EMV payload validation", () => {
  const valid = {
    key: "merchant@example.com",
    name: "Comércio Teste",
    city: "Poços de Caldas",
    amount: 49.9,
    txId: "ORDER123",
  };

  it("creates a normalized EMV payload with a four-character CRC", () => {
    const payload = generatePixPayload(valid);
    expect(payload).toContain("540549.90");
    expect(payload).toContain("5914Comercio Teste");
    expect(payload).toMatch(/6304[0-9A-F]{4}$/);
    expect(payload).toContain("Comercio Teste");
    expect(payload).toContain("6015Pocos de Caldas");
  });

  it("rejects missing keys and receiver identity", () => {
    expect(() => generatePixPayload({ ...valid, key: " " })).toThrow("PIX_KEY_INVALID");
    expect(() => generatePixPayload({ ...valid, name: " " })).toThrow("PIX_RECEIVER_INVALID");
    expect(() => generatePixPayload({ ...valid, city: " " })).toThrow("PIX_RECEIVER_INVALID");
  });

  it("rejects invalid amounts and transaction IDs", () => {
    for (const amount of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1000000]) {
      expect(() => generatePixPayload({ ...valid, amount })).toThrow("PIX_AMOUNT_INVALID");
    }
    expect(() => generatePixPayload({ ...valid, txId: "ORDER 123!" })).toThrow("PIX_TXID_INVALID");
    expect(() => generatePixPayload({ ...valid, txId: "X".repeat(26) })).toThrow("PIX_TXID_INVALID");
  });

  it("rejects malformed payloads before QR generation", async () => {
    await expect(generatePixImageBase64("not-a-pix-payload")).rejects.toThrow("PIX_PAYLOAD_INVALID");
  });
});
