import 'dotenv/config';
import axios from 'axios';
import {
  BusinessSearchRequest,
  BusinessSearchResult,
  FoundBusiness,
  ProspectingProviderStatus,
} from '../../../types/prospecting.types';
import { BusinessProspectingProvider } from './businessProspectingProvider';

type GeocodeResult = { lat: number; lon: number };
type OpenPlace = {
  place_id?: string;
  name?: string;
  lat?: number;
  lon?: number;
  category?: string;
  categories?: string[];
  address?: {
    formatted?: string;
    locality?: string;
    region?: string;
    postal_code?: string;
    country_code?: string;
  };
  phone?: string;
  website?: string;
  confidence?: number;
};

export class OpenPlacesProvider implements BusinessProspectingProvider {
  readonly name = 'OPEN_PLACES';
  private readonly apiKey = process.env.OPEN_PLACES_API_KEY || process.env.OPA_KEY || '';
  private readonly enabled = String(process.env.OPEN_PLACES_ENABLED || '').toLowerCase() === 'true';
  private readonly timeoutMs = Math.max(5000, Number(process.env.OPEN_PLACES_TIMEOUT_MS) || 20000);
  private static readonly geocodeCache = new Map<string, { value: GeocodeResult; expiresAt: number }>();
  private static geocodeQueue: Promise<void> = Promise.resolve();
  private static lastGeocodeAt = 0;

  getStatus(): ProspectingProviderStatus {
    return this.enabled && this.apiKey ? 'CONFIGURED' : 'NOT_CONFIGURED';
  }

  async searchBusinesses(request: BusinessSearchRequest): Promise<BusinessSearchResult> {
    if (this.getStatus() !== 'CONFIGURED') {
      throw new Error('PROSPECTING_NOT_CONFIGURED: Configure OPEN_PLACES_API_KEY e OPEN_PLACES_ENABLED=true.');
    }

    const location = await this.geocodeCity(request);
    const requested = Number(request.maxResults) > 0 ? Number(request.maxResults) : 20;
    // Open Places text search has a documented maximum of 20 results per request.
    const limit = Math.min(Math.floor(requested), 20);
    const query = [request.niche, request.subniche].filter(Boolean).join(' ').trim();
    if (!query) throw new Error('PROSPECTING_QUERY_REQUIRED');

    try {
      const response = await axios.get('https://api.openplacesapi.com/v1/places', {
        params: {
          q: query,
          lat: location.lat,
          lon: location.lon,
          radius_mi: Math.min(50, Math.max(1, Number(process.env.OPEN_PLACES_RADIUS_MI) || 25)),
          limit,
          min_confidence: Number(process.env.OPEN_PLACES_MIN_CONFIDENCE) || 0.6,
        },
        headers: { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' },
        timeout: this.timeoutMs,
      });

      const results: OpenPlace[] = Array.isArray(response.data?.results) ? response.data.results : [];
      const businesses: FoundBusiness[] = results
        .filter(place => String(place.name || '').trim())
        .map(place => this.mapPlace(place, request));

      return {
        provider: this.name,
        providerSearchId: response.data?.meta?.request_id,
        totalFound: businesses.length,
        businesses,
        requestedLimit: Number.isFinite(requested) ? Math.floor(requested) : 20,
        appliedLimit: limit,
        providerLimit: 20,
        truncated: requested > limit && businesses.length >= limit,
      };
    } catch (error: any) {
      const status = error.response?.status;
      if (status === 401 || status === 403) throw new Error('OPEN_PLACES_API_KEY_INVALID');
      if (status === 402) throw new Error('OPEN_PLACES_QUOTA_EXHAUSTED: confira o saldo da conta Open Places.');
      if (status === 429) throw new Error('OPEN_PLACES_RATE_LIMITED: aguarde antes de tentar novamente.');
      throw new Error(`OPEN_PLACES_SEARCH_FAILED: ${status || error.code || 'NETWORK_ERROR'}`);
    }
  }

  private async geocodeCity(request: BusinessSearchRequest): Promise<GeocodeResult> {
    const city = String(request.city || request.region || '').trim();
    if (!city) throw new Error('PROSPECTING_CITY_REQUIRED');
    const state = String(request.state || '').trim();
    const country = String(request.country || 'Brazil').trim();
    const cacheKey = `${city.toLowerCase()}|${state.toLowerCase()}|${country.toLowerCase()}`;
    const cached = OpenPlacesProvider.geocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const run = async (): Promise<GeocodeResult> => {
      const waitMs = Math.max(0, 1100 - (Date.now() - OpenPlacesProvider.lastGeocodeAt));
      if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
      OpenPlacesProvider.lastGeocodeAt = Date.now();

      try {
        const response = await axios.get('https://nominatim.openstreetmap.org/search', {
          params: {
            q: [city, state, country].filter(Boolean).join(', '),
            format: 'jsonv2',
            limit: 1,
            countrycodes: country.toLowerCase().includes('brazil') || country.toLowerCase() === 'br' ? 'br' : undefined,
          },
          headers: {
            'User-Agent': 'SALE-IA-V2/1.0 (https://github.com/RuiBarbosasilva/sale-ia-v2)',
            'Accept-Language': 'pt-BR,pt;q=0.9',
          },
          timeout: this.timeoutMs,
        });
        const first = Array.isArray(response.data) ? response.data[0] : null;
        const lat = Number(first?.lat);
        const lon = Number(first?.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          throw new Error('GEOCODE_NO_RESULT');
        }
        const value = { lat, lon };
        OpenPlacesProvider.geocodeCache.set(cacheKey, { value, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000 });
        return value;
      } catch (error: any) {
        if (error.message === 'GEOCODE_NO_RESULT') throw error;
        throw new Error(`CITY_GEOCODING_FAILED: ${error.response?.status || error.code || 'NETWORK_ERROR'}`);
      }
    };

    const result = OpenPlacesProvider.geocodeQueue.then(run, run);
    OpenPlacesProvider.geocodeQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private mapPlace(place: OpenPlace, request: BusinessSearchRequest): FoundBusiness {
    return {
      providerPlaceId: place.place_id,
      name: String(place.name || '').trim(),
      category: place.category || place.categories?.[0] || request.niche,
      subcategory: request.subniche,
      address: place.address?.formatted || undefined,
      city: place.address?.locality || request.city,
      state: request.state || place.address?.region,
      postalCode: place.address?.postal_code,
      phone: place.phone,
      website: place.website,
      description: typeof place.confidence === 'number'
        ? `Fonte Open Places/Overture; confianca do registro: ${place.confidence.toFixed(2)}. © OpenStreetMap contributors, Overture Maps Foundation.`
        : 'Fonte Open Places/Overture. © OpenStreetMap contributors, Overture Maps Foundation.',
    };
  }
}

export const openPlacesProvider = new OpenPlacesProvider();
