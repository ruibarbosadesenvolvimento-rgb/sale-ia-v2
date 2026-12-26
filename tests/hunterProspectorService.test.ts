jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    business: { create: jest.fn(), update: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  },
}));
jest.mock('../src/services/prospecting/providers/businessProspectingManager', () => ({
  businessProspectingManager: {
    getActiveProvider: jest.fn(() => ({ name: 'OPEN_PLACES' })),
    searchBusinesses: jest.fn(),
  },
}));
jest.mock('../src/services/prospecting/websiteProspectorService', () => ({
  websiteProspectorService: { searchProspects: jest.fn() },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { businessProspectingManager } from '../src/services/prospecting/providers/businessProspectingManager';
import { websiteProspectorService } from '../src/services/prospecting/websiteProspectorService';
import { hunterProspectorService } from '../src/services/hunterProspectorService';

describe('Hunter Prospector modes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (businessProspectingManager.getActiveProvider as jest.Mock).mockReturnValue({ name: 'OPEN_PLACES' });
    (businessProspectingManager.searchBusinesses as jest.Mock).mockResolvedValue({ provider: 'OPEN_PLACES', businesses: [] });
    (prisma.business.create as jest.Mock).mockImplementation(async ({ data }: any) => ({ id: 'business-1', ...data }));
    (prisma.business.update as jest.Mock).mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    (prisma.business.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.business.count as jest.Mock).mockResolvedValue(0);
  });

  it('searches all niches for website clients by default', async () => {
    (websiteProspectorService.searchProspects as jest.Mock).mockResolvedValue({ totalFound: 12, totalQualified: 8 });
    const result = await hunterProspectorService.search({ mode: 'WEBSITE_CLIENTS', region: 'Poços de Caldas', state: 'MG' });
    expect(websiteProspectorService.searchProspects).toHaveBeenCalledWith(expect.objectContaining({
      region: 'Poços de Caldas', state: 'MG', country: 'BR', niche: 'ALL', maxResults: 50,
    }));
    expect(result.mode).toBe('WEBSITE_CLIENTS');
    expect(result).toMatchObject({ totalQualified: 8 });
    expect(businessProspectingManager.searchBusinesses).not.toHaveBeenCalled();
  });

  it('stores generic segment-region prospects in the Business table', async () => {
    (businessProspectingManager.searchBusinesses as jest.Mock).mockResolvedValue({
      provider: 'OPEN_PLACES',
      businesses: [
        { name: 'Clínica Exemplo', category: 'Clínica', city: 'Vitória', state: 'ES', phone: '2733334444' },
        { name: 'Clínica Exemplo', category: 'Clínica', city: 'Vitória', state: 'ES', phone: '2733334444' },
      ],
    });

    const result = await hunterProspectorService.search({
      mode: 'SEGMENT_REGION', segment: 'Clínicas', city: 'Vitória', state: 'ES', maxResults: 1000,
    });

    expect(businessProspectingManager.searchBusinesses).toHaveBeenCalledWith(expect.objectContaining({
      niche: 'Clínicas', city: 'Vitória', region: 'Vitória', state: 'ES', maxResults: 100,
    }));
    expect(prisma.business.create).toHaveBeenCalledTimes(1);
    expect(result.totalFound).toBe(2);
    expect(result.totalCreated).toBe(1);
    expect(result.totalDuplicates).toBe(1);
    expect(websiteProspectorService.searchProspects).not.toHaveBeenCalled();
  });

  it('updates an existing generic business without erasing known contact data', async () => {
    (businessProspectingManager.searchBusinesses as jest.Mock).mockResolvedValue({
      provider: 'OPEN_PLACES',
      businesses: [{ name: 'Empresa Existente', city: 'Campinas', state: 'SP', address: 'Rua A, 10', phone: null, website: null }],
    });
    (prisma.business.findMany as jest.Mock).mockResolvedValue([{
      id: 'existing-1', name: 'Empresa Existente', city: 'Campinas', state: 'SP', address: 'Rua A, 10',
      phone: '19999990000', website: 'https://empresa.example', category: 'Serviços',
    }]);

    const result = await hunterProspectorService.search({ mode: 'SEGMENT_REGION', segment: 'Serviços', city: 'Campinas', state: 'SP' });

    expect(prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'existing-1' },
      data: expect.objectContaining({ phone: '19999990000', website: 'https://empresa.example', category: 'Serviços' }),
    }));
    expect(result.totalUpdated).toBe(1);
  });

  it('lists saved generic leads with safe filters and bounded pagination', async () => {
    (prisma.business.findMany as jest.Mock).mockResolvedValue([{ id: 'lead-1', name: 'Clínica Exemplo' }]);
    (prisma.business.count as jest.Mock).mockResolvedValue(1);

    const result = await hunterProspectorService.listBusinesses({
      segment: 'Clínicas', city: 'Vitória', state: 'ES', search: 'Clínica', page: 0, limit: 500,
    });

    expect(prisma.business.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        segment: { contains: 'Clínicas' }, city: { contains: 'Vitória' },
        state: 'ES', name: { contains: 'Clínica' },
      },
      skip: 0, take: 100,
    }));
    expect(result).toMatchObject({ total: 1, page: 1, limit: 100, totalPages: 1 });
  });

  it('fails fast when no real prospecting provider is configured', async () => {
    (businessProspectingManager.getActiveProvider as jest.Mock).mockReturnValue(null);
    await expect(hunterProspectorService.search({ mode: 'WEBSITE_CLIENTS', region: 'Brasil' }))
      .rejects.toThrow('PROSPECTING_NOT_CONFIGURED');
    expect(websiteProspectorService.searchProspects).not.toHaveBeenCalled();
    expect(businessProspectingManager.searchBusinesses).not.toHaveBeenCalled();
  });

  it('rejects an unknown mode', async () => {
    await expect(hunterProspectorService.search({ mode: 'OTHER' as any, region: 'Brasil' })).rejects.toThrow('HUNTER_MODE_INVALID');
  });

  it('requires a location', async () => {
    await expect(hunterProspectorService.search({ mode: 'WEBSITE_CLIENTS' })).rejects.toThrow('HUNTER_LOCATION_REQUIRED');
  });

  it('requires a segment in segment mode', async () => {
    await expect(hunterProspectorService.search({ mode: 'SEGMENT_REGION', region: 'Brasil' })).rejects.toThrow('HUNTER_SEGMENT_REQUIRED');
  });
  it('does not merge two same-name branches at different addresses', async () => {
    (businessProspectingManager.searchBusinesses as jest.Mock).mockResolvedValue({
      provider: 'OPEN_PLACES',
      businesses: [{ name: 'Farmácia Central', city: 'Campinas', state: 'SP', address: 'Rua Nova, 200', phone: null, website: null }],
    });
    (prisma.business.findMany as jest.Mock).mockResolvedValue([{
      id: 'branch-1', name: 'Farmácia Central', city: 'Campinas', state: 'SP',
      address: 'Rua Antiga, 10', phone: null, website: null,
    }]);

    const result = await hunterProspectorService.search({
      mode: 'SEGMENT_REGION', segment: 'Farmácias', city: 'Campinas', state: 'SP',
    });

    expect(prisma.business.create).toHaveBeenCalledTimes(1);
    expect(prisma.business.update).not.toHaveBeenCalled();
    expect(result.totalCreated).toBe(1);
  });

  it('matches the correct candidate by phone even when another same-city record appears first', async () => {
    (businessProspectingManager.searchBusinesses as jest.Mock).mockResolvedValue({
      provider: 'OPEN_PLACES',
      businesses: [{ name: 'Clínica Nova', city: 'Campinas', state: 'SP', phone: '(19) 3333-2222' }],
    });
    (prisma.business.findMany as jest.Mock).mockResolvedValue([
      { id: 'wrong-branch', name: 'Clínica Nova', city: 'Campinas', state: 'SP', phone: '19999990000', address: 'Rua A' },
      { id: 'right-branch', name: 'Outra razão social', city: 'Campinas', state: 'SP', phone: '1933332222', address: 'Rua B' },
    ]);

    const result = await hunterProspectorService.search({
      mode: 'SEGMENT_REGION', segment: 'Clínicas', city: 'Campinas', state: 'SP',
    });

    expect(prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'right-branch' },
    }));
    expect(prisma.business.create).not.toHaveBeenCalled();
    expect(result.totalUpdated).toBe(1);
  });

});
