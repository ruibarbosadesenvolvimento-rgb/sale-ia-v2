jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: { websiteDemo: { findMany: jest.fn() } },
}));
jest.mock('../src/services/website/websiteService', () => ({ websiteService: {} }));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { WebsiteController } from '../src/controllers/websiteController';

describe('WebsiteController.listDemos', () => {
  const controller = new WebsiteController();
  const response = () => {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
  };

  beforeEach(() => jest.clearAllMocks());

  it('uses the shared Prisma client and returns the latest demos', async () => {
    const demos = [{ id: 'demo-1' }];
    (prisma.websiteDemo.findMany as jest.Mock).mockResolvedValue(demos);
    const res = response();

    await controller.listDemos({} as any, res);

    expect(prisma.websiteDemo.findMany).toHaveBeenCalledWith({
      orderBy: { generatedAt: 'desc' }, take: 50, include: { prospect: true },
    });
    expect(res.json).toHaveBeenCalledWith({ success: true, demos });
  });

  it('returns a controlled error when the database query fails', async () => {
    (prisma.websiteDemo.findMany as jest.Mock).mockRejectedValue(new Error('DB_UNAVAILABLE'));
    const res = response();

    await controller.listDemos({} as any, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'DB_UNAVAILABLE' });
  });
});
