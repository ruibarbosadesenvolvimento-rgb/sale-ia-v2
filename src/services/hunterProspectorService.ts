import { websiteProspectorService } from './prospecting/websiteProspectorService';
import { businessProspectingManager } from './prospecting/providers/businessProspectingManager';

export type HunterProspectingMode = 'WEBSITE_CLIENTS' | 'SEGMENT_REGION';

export interface HunterProspectingInput {
  mode: HunterProspectingMode;
  region?: string;
  city?: string;
  state?: string;
  country?: string;
  segment?: string;
  subsegment?: string;
  maxResults?: number;
}

function clean(value: unknown, max = 120): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export class HunterProspectorService {
  async search(input: HunterProspectingInput) {
    const mode = clean(input?.mode, 40).toUpperCase() as HunterProspectingMode;
    if (!['WEBSITE_CLIENTS', 'SEGMENT_REGION'].includes(mode)) {
      throw new Error('HUNTER_MODE_INVALID');
    }

    const region = clean(input.region);
    const city = clean(input.city);
    const state = clean(input.state, 60);
    if (!region && !city) throw new Error('HUNTER_LOCATION_REQUIRED');

    const segment = clean(input.segment, 100);
    if (mode === 'SEGMENT_REGION' && !segment) {
      throw new Error('HUNTER_SEGMENT_REQUIRED');
    }

    const requestedLimit = Number(input.maxResults);
    const maxResults = Number.isFinite(requestedLimit)
      ? Math.min(100, Math.max(1, Math.floor(requestedLimit)))
      : 50;

    if (!businessProspectingManager.getActiveProvider()) {
      throw new Error('PROSPECTING_NOT_CONFIGURED');
    }

    const search = await websiteProspectorService.searchProspects({
      region: region || city,
      city: city || undefined,
      state: state || undefined,
      country: clean(input.country, 2).toUpperCase() || 'BR',
      niche: mode === 'WEBSITE_CLIENTS' ? (segment || 'ALL') : segment,
      subniche: clean(input.subsegment, 100) || undefined,
      maxResults,
    });

    return {
      mode,
      objective: mode === 'WEBSITE_CLIENTS'
        ? 'Encontrar empresas com oportunidade de criação ou melhoria de site'
        : 'Encontrar empresas do segmento selecionado na região informada',
      location: { city: city || null, region: region || null, state: state || null, country: clean(input.country, 2).toUpperCase() || 'BR' },
      segment: mode === 'WEBSITE_CLIENTS' ? (segment || 'ALL') : segment,
      ...search,
    };
  }
}

export const hunterProspectorService = new HunterProspectorService();
