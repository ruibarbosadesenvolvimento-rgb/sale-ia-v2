// src/services/prospecting/providers/businessProspectingManager.ts

import { BusinessProspectingProvider } from './businessProspectingProvider';
import { openPlacesProvider } from './openPlacesProvider';
import { googlePlacesProvider } from './googlePlacesProvider';
import { BusinessSearchRequest, BusinessSearchResult, ProspectingProviderStatus } from '../../../types/prospecting.types';

export class BusinessProspectingManager {
  // Prefer Open Places: it has a no-card starter allowance and open Overture data.
  // Google Places remains available as an explicitly configured alternative.
  private providers: BusinessProspectingProvider[] = [openPlacesProvider, googlePlacesProvider];

  getStatus(): { provider: string; status: ProspectingProviderStatus }[] {
    return this.providers.map(p => ({ provider: p.name, status: p.getStatus() }));
  }

  getActiveProvider(): BusinessProspectingProvider | null {
    return this.providers.find(p => p.getStatus() === 'CONFIGURED') || null;
  }

  async searchBusinesses(request: BusinessSearchRequest): Promise<BusinessSearchResult> {
    const provider = this.getActiveProvider();
    if (!provider) {
      throw new Error('PROSPECTING_NOT_CONFIGURED: Configure OPEN_PLACES_API_KEY + OPEN_PLACES_ENABLED=true (sem cartao) ou GOOGLE_PLACES_API_KEY + GOOGLE_PLACES_ENABLED=true.');
    }
    return provider.searchBusinesses(request);
  }

  async getBusinessDetails(placeId: string): Promise<any> {
    const provider = this.getActiveProvider();
    if (!provider || typeof provider.getBusinessDetails !== 'function') {
      return null;
    }
    try {
      return await provider.getBusinessDetails(placeId);
    } catch (error: any) {
      console.error('[BusinessProspectingManager] getBusinessDetails failed:', error.message);
      return null;
    }
  }
}

export const businessProspectingManager = new BusinessProspectingManager();