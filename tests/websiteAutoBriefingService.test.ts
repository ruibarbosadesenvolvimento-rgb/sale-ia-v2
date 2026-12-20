jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: { websiteProspect: { findUnique: jest.fn() } },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { websiteAutoBriefingService } from '../src/services/prospecting/websiteAutoBriefingService';

const db = prisma as any;

describe('website auto briefing data fallbacks', () => {
  beforeEach(() => jest.clearAllMocks());

  it('uses prospect category when segment is missing', async () => {
    db.websiteProspect.findUnique.mockResolvedValue({
      id: 'prospect-1',
      companyName: 'Pizzaria Central',
      segment: null,
      category: 'Pizzaria',
      city: 'Poços de Caldas',
      state: 'MG',
      currentWebsite: null,
      phone: null,
      whatsapp: null,
      email: null,
      address: null,
      description: null,
      businessHours: null,
      rating: null,
      reviewCount: null,
    });

    const briefing = await websiteAutoBriefingService.generateBriefing('prospect-1');

    expect(briefing.segment).toBe('Pizzaria');
    expect(briefing.recommendedArchitecture).toBe('restaurant-conversion');
    expect(briefing.conversionGoal).toBe('Reservas ou pedidos via WhatsApp');
  });
});
