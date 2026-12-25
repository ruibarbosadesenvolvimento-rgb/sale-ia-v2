jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    websiteDemo: { findUnique: jest.fn() },
  },
}));

jest.mock('../src/services/website/websiteService', () => ({ websiteService: {} }));
jest.mock('../src/services/website/websiteImportedTemplateService', () => ({ websiteImportedTemplateService: {} }));
jest.mock('../src/services/website/rbFactorySiteMaintenanceService', () => ({ rbFactorySiteMaintenanceService: {} }));
jest.mock('../src/services/website/netlifyDeploymentService', () => ({ netlifyDeploymentService: {} }));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { websiteStudioController } from '../src/controllers/websiteStudioController';

const db = prisma as any;

describe('public website demo preview security', () => {
  beforeEach(() => jest.clearAllMocks());

  it('serves demo HTML in a sandboxed opaque origin', async () => {
    db.websiteDemo.findUnique.mockResolvedValue({
      id: 'demo-1',
      sourceCode: '<html><script>document.cookie</script></html>',
    });
    const headers: Record<string, string> = {};
    const res: any = {
      setHeader: jest.fn((name: string, value: string) => { headers[name] = value; }),
      send: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await websiteStudioController.getHtml({ params: { id: 'demo-1' } } as any, res);

    expect(headers['Content-Security-Policy']).toContain('sandbox allow-scripts');
    expect(headers['Content-Security-Policy']).toContain('allow-popups-to-escape-sandbox');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Cache-Control']).toBe('no-store');
    expect(res.send).toHaveBeenCalledWith('<html><script>document.cookie</script></html>');
  });

  it('returns 404 without serving HTML when the demo is missing', async () => {
    db.websiteDemo.findUnique.mockResolvedValue(null);
    const res: any = {
      setHeader: jest.fn(),
      send: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await websiteStudioController.getHtml({ params: { id: 'missing' } } as any, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).toHaveBeenCalledWith('Demo não encontrada');
    expect(res.setHeader).not.toHaveBeenCalledWith('Content-Security-Policy', expect.anything());
  });
});
