jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    websiteProspectingSearch: { create: jest.fn(), update: jest.fn() },
    websiteProspect: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), create: jest.fn() },
  },
}));

jest.mock('../src/services/prospecting/providers/businessProspectingManager', () => ({
  businessProspectingManager: {
    searchBusinesses: jest.fn(),
    getBusinessDetails: jest.fn(),
    getActiveProvider: jest.fn(() => ({ name: 'OPEN_PLACES' })),
  },
}));

jest.mock('../src/services/website/websiteAuditService', () => ({
  websiteAuditService: { audit: jest.fn() },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { businessProspectingManager } from '../src/services/prospecting/providers/businessProspectingManager';
import { websiteAuditService } from '../src/services/website/websiteAuditService';
import { websiteProspectorService } from '../src/services/prospecting/websiteProspectorService';

const db = prisma as any;

describe('Website prospecting keeps known website data', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.websiteProspectingSearch.create.mockResolvedValue({ id: 'search-1' });
    db.websiteProspectingSearch.update.mockResolvedValue({});
    db.websiteProspect.findFirst.mockResolvedValue({
      id: 'prospect-1',
      companyName: 'Empresa Conhecida',
      businessName: 'Empresa Conhecida',
      currentWebsite: 'https://empresa.example',
      city: 'Poços de Caldas',
      state: 'MG',
      country: 'BR',
    });
    db.websiteProspect.update.mockResolvedValue({});
    (businessProspectingManager.searchBusinesses as jest.Mock).mockResolvedValue({
      provider: 'OPEN_PLACES',
      businesses: [{
        name: 'Empresa Conhecida',
        providerPlaceId: 'place-1',
        city: 'Poços de Caldas',
        state: 'MG',
        website: null,
      }],
    });
    (businessProspectingManager.getBusinessDetails as jest.Mock).mockResolvedValue({
      city: 'Poços de Caldas',
      state: 'MG',
      website: null,
    });
    (websiteAuditService.audit as jest.Mock).mockResolvedValue({
      reachable: true,
      auditScore: 90,
    });
  });

  it('does not overwrite a stored website when provider details omit the website field', async () => {
    await websiteProspectorService.searchProspects({
      city: 'Poços de Caldas',
      region: 'Poços de Caldas',
      state: 'MG',
      niche: 'restaurante',
    } as any);

    expect(websiteAuditService.audit).toHaveBeenCalledWith('https://empresa.example');
    expect(db.websiteProspect.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'prospect-1' },
      data: expect.objectContaining({
        currentWebsite: 'https://empresa.example',
        websiteStatus: 'HAS_WEBSITE',
        websiteOpportunityStatus: 'WEBSITE_GOOD',
        source: 'OPEN_PLACES',
      }),
    }));
  });

  it('keeps the website found in search when the details response omits it', async () => {
    db.websiteProspect.findFirst.mockResolvedValue({
      id: 'prospect-2',
      companyName: 'Outra Empresa',
      currentWebsite: null,
      city: 'Poços de Caldas',
      state: 'MG',
      country: 'BR',
    });
    (businessProspectingManager.searchBusinesses as jest.Mock).mockResolvedValue({
      businesses: [{
        name: 'Outra Empresa',
        providerPlaceId: 'place-2',
        city: 'Poços de Caldas',
        website: 'https://outra.example',
      }],
    });

    await websiteProspectorService.searchProspects({
      city: 'Poços de Caldas',
      region: 'Poços de Caldas',
      state: 'MG',
      niche: 'restaurante',
    } as any);

    expect(websiteAuditService.audit).toHaveBeenCalledWith('https://outra.example');
    expect(db.websiteProspect.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'prospect-2' },
      data: expect.objectContaining({
        currentWebsite: 'https://outra.example',
        websiteStatus: 'HAS_WEBSITE',
      }),
    }));
  });
});
