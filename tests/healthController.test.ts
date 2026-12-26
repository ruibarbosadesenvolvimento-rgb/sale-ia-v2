import { healthLive, healthReady } from "../src/controllers/healthController";
import { prisma } from "../src/db";

jest.mock("../src/db", () => ({
  prisma: { $queryRaw: jest.fn() },
}));

const mockResponse = () => {
  const res: any = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe("health endpoints", () => {
  beforeEach(() => jest.clearAllMocks());

  it("reports liveness without depending on external services", () => {
    const res = mockResponse();
    healthLive({} as any, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ status: "ok", service: "SALE-IA-V2" });
  });

  it("reports ready when the database responds", async () => {
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ "?column?": 1 }]);
    const res = mockResponse();
    await healthReady({} as any, res);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ status: "ready", checks: { database: "ok" } });
  });

  it("returns 503 without exposing database errors when the database is unavailable", async () => {
    (prisma.$queryRaw as jest.Mock).mockRejectedValue(new Error("private connection details"));
    const res = mockResponse();
    await healthReady({} as any, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json.mock.calls[0][0]).toMatchObject({ status: "not_ready", checks: { database: "unavailable" } });
    expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("private connection details");
  });
});
