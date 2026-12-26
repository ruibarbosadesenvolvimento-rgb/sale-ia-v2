import QRCode from "qrcode";

function formatTag(id: string, value: string): string {
  const length = Buffer.byteLength(value, "utf8");
  if (length > 99) throw new Error("PIX_FIELD_TOO_LONG");
  return id + length.toString().padStart(2, "0") + value;
}

function calculateCRC16(str: string): string {
  let crc = 0xFFFF;
  for (let i = 0; i < Buffer.byteLength(str, "utf8"); i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0
        ? ((crc << 1) ^ 0x1021) & 0xFFFF
        : (crc << 1) & 0xFFFF;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export interface PixOptions {
  key: string;
  name: string;
  city: string;
  amount: number;
  txId?: string;
}

function normalizeAscii(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "").trim();
}

export function generatePixPayload({ key, name, city, amount, txId = "***" }: PixOptions): string {
  const cleanKey = typeof key === "string" ? key.trim() : "";
  const cleanName = normalizeAscii(typeof name === "string" ? name : "").slice(0, 25);
  const cleanCity = normalizeAscii(typeof city === "string" ? city : "").slice(0, 15);
  const cleanTxId = typeof txId === "string" ? txId.trim() : "";

  if (!cleanKey || !/^[\\x20-\\x7E]+$/.test(cleanKey) || Buffer.byteLength(cleanKey, "utf8") > 77) {
    throw new Error("PIX_KEY_INVALID");
  }
  if (!cleanName || !cleanCity) throw new Error("PIX_RECEIVER_INVALID");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999.99) {
    throw new Error("PIX_AMOUNT_INVALID");
  }
  if (!/^[A-Za-z0-9]{1,25}$/.test(cleanTxId) && cleanTxId !== "***") {
    throw new Error("PIX_TXID_INVALID");
  }

  const formattedAmount = amount.toFixed(2);
  const merchantAccountInfo = formatTag("00", "br.gov.bcb.pix") + formatTag("01", cleanKey);
  const additionalData = formatTag("05", cleanTxId);
  const payloadWithoutCrc =
    formatTag("00", "01") +
    formatTag("01", "12") +
    formatTag("26", merchantAccountInfo) +
    formatTag("52", "0000") +
    formatTag("53", "986") +
    formatTag("54", formattedAmount) +
    formatTag("58", "BR") +
    formatTag("59", cleanName) +
    formatTag("60", cleanCity) +
    formatTag("62", additionalData) +
    "6304";

  return payloadWithoutCrc + calculateCRC16(payloadWithoutCrc);
}

export async function generatePixImageBase64(pixCode: string): Promise<string> {
  if (typeof pixCode !== "string" || !pixCode.startsWith("000201") || !/6304[0-9A-F]{4}$/.test(pixCode)) {
    throw new Error("PIX_PAYLOAD_INVALID");
  }
  return QRCode.toDataURL(pixCode);
}
