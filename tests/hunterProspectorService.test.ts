jest.mock('../src/services/prospecting/providers/businessProspectingManager', () => ({
  businessProspectingManager: { getActiveProvider: jest.fn(() => ({ name: 'OPEN_PLACES' })) },
}));

jest.mock('../src/services/prospecting/websiteProspectorService', () => ({
  websiteProspectorService: { searchProspects: jest.fn() },
}));

import { businessProspectingManager } from '../src/services/prospecting/providers/businessProspectingManager';
import { websiteProspectorService } from '../src/services/prospecting/websiteProspectorService';
import { hunterProspectorService } from '../src/services/hunterProspectorService';

describe('Hunter Prospector modes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (businessProspectingManager.getActiveProvider as jest.Mock).mockReturnValue({ name: 'OPEN_PLACES' });
  });

  it('searches all niches for website clients by default', async () => {
    (websiteProspectorService.searchProspects as jest.Mock).mockResolvedValue({ totalFound: 12, totalQualified: 8 });
    const result = await hunterProspectorService.search({ mode: 'WEBSITE_CLIENTS', region: 'Poços de Caldas', state: 'MG' });
    expect(websiteProspectorService.searchProspects).toHaveBeenCalledWith(expect.objectContaining({
      region: 'Poços de Caldas', state: 'MG', country: 'BR', niche: 'ALL', maxResults: 50,
    }));
    expect(result.mode).toBe('WEBSITE_CLIENTS');
    expect(result.totalQualified).toBe(8);
  });

  it('searches only the selected segment and clamps the result limit', async () => {
    (websiteProspectorService.searchProspects as jest.Mock).mockResolvedValue({ totalFound: 5 });
    await hunterProspectorService.search({ mode: 'SEGMENT_REGION', segment: 'Clínicas', city: 'Vitória', state: 'ES', maxResults: 1000 });
    expect(websiteProspectorService.searchProspects).toHaveBeenCalledWith(expect.objectContaining({
      niche: 'Clínicas', city: 'Vitória', region: 'Vitória', state: 'ES', maxResults: 100,
    }));
  });

  it('fails fast when no real prospecting provider is configured', async () => {
    (businessProspectingManager.getActiveProvider as jest.Mock).mockReturnValue(null);
    await expect(hunterProspectorService.search({ mode: 'WEBSITE_CLIENTS', region: 'Brasil' }))
      .rejects.toThrow('PROSPECTING_NOT_CONFIGURED');
    expect(websiteProspectorService.searchProspects).not.toHaveBeenCalled();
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
});
