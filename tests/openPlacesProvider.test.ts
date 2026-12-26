import axios from 'axios';
import { OpenPlacesProvider } from '../src/services/prospecting/providers/openPlacesProvider';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('OpenPlacesProvider', () => {
  const previousEnabled = process.env.OPEN_PLACES_ENABLED;
  const previousKey = process.env.OPEN_PLACES_API_KEY;
  let provider: OpenPlacesProvider;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.OPEN_PLACES_ENABLED = 'true';
    process.env.OPEN_PLACES_API_KEY = 'test-open-places-key';
    provider = new OpenPlacesProvider();
  });

  afterAll(() => {
    if (previousEnabled === undefined) delete process.env.OPEN_PLACES_ENABLED;
    else process.env.OPEN_PLACES_ENABLED = previousEnabled;
    if (previousKey === undefined) delete process.env.OPEN_PLACES_API_KEY;
    else process.env.OPEN_PLACES_API_KEY = previousKey;
  });

  it('reports configured only when enabled and a key is present', () => {
    expect(provider.getStatus()).toBe('CONFIGURED');
  });

  it('geocodes once, searches nearby and maps Overture results to prospects', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: [{ lat: '-21.7878', lon: '-46.5614' }] } as any)
      .mockResolvedValueOnce({
        data: {
          meta: { request_id: 'req-1' },
          results: [{
            place_id: 'overture:place-1',
            name: 'Pizzaria Teste',
            category: 'pizza_restaurant',
            lat: -21.78,
            lon: -46.56,
            address: { formatted: 'Rua Exemplo, 10', locality: 'Pocos de Caldas', region: 'MG', postal_code: '37701-000' },
            phone: '+5535999999999',
            website: 'https://example.com',
            confidence: 0.91,
          }],
        },
      } as any);

    const result = await provider.searchBusinesses({ city: 'Pocos de Caldas', state: 'MG', niche: 'pizzaria', maxResults: 30 });

    expect(mockedAxios.get).toHaveBeenNthCalledWith(1, 'https://nominatim.openstreetmap.org/search', expect.objectContaining({
      params: expect.objectContaining({ q: 'Pocos de Caldas, MG, Brazil', format: 'jsonv2', limit: 1 }),
      headers: expect.objectContaining({ 'User-Agent': expect.stringContaining('SALE-IA-V2') }),
    }));
    expect(mockedAxios.get).toHaveBeenNthCalledWith(2, 'https://api.openplacesapi.com/v1/places', expect.objectContaining({
      params: expect.objectContaining({ q: 'pizzaria', lat: -21.7878, lon: -46.5614, limit: 20 }),
      headers: { Authorization: 'Bearer test-open-places-key', Accept: 'application/json' },
    }));
    expect(result.provider).toBe('OPEN_PLACES');
    expect(result.providerSearchId).toBe('req-1');
    expect(result).toMatchObject({ requestedLimit: 30, appliedLimit: 20, providerLimit: 20, truncated: false });
    expect(result.businesses[0]).toEqual(expect.objectContaining({
      providerPlaceId: 'overture:place-1',
      name: 'Pizzaria Teste',
      city: 'Pocos de Caldas',
      state: 'MG',
      phone: '+5535999999999',
      website: 'https://example.com',
    }));
  });

  it('translates exhausted free quota into an actionable error', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: [{ lat: '-21.7878', lon: '-46.5614' }] } as any)
      .mockRejectedValueOnce({ response: { status: 402 } });
    await expect(provider.searchBusinesses({ city: 'CidadeQuotaTest', state: 'MG', niche: 'pizzaria' }))
      .rejects.toThrow('OPEN_PLACES_QUOTA_EXHAUSTED');
  });
});
