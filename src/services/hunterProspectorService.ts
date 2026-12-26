import { prisma } from '../modules/mercadoLivre/lib/prisma';
import { businessProspectingManager } from './prospecting/providers/businessProspectingManager';
import { websiteProspectorService } from './prospecting/websiteProspectorService';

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

function normalize(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

export class HunterProspectorService {
  async listBusinesses(filters: { segment?: unknown; city?: unknown; state?: unknown; search?: unknown; page?: unknown; limit?: unknown } = {}) {
    const pageValue = Number(filters.page);
    const limitValue = Number(filters.limit);
    const page = Number.isFinite(pageValue) ? Math.min(100000, Math.max(1, Math.floor(pageValue))) : 1;
    const limit = Number.isFinite(limitValue) ? Math.min(100, Math.max(1, Math.floor(limitValue))) : 50;
    const where: any = {};
    const segment = clean(filters.segment, 100);
    const city = clean(filters.city, 120);
    const state = clean(filters.state, 60);
    const search = clean(filters.search, 160);
    if (segment) where.segment = { contains: segment };
    if (city) where.city = { contains: city };
    if (state) where.state = state;
    if (search) where.name = { contains: search };

    const [businesses, total] = await Promise.all([
      prisma.business.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.business.count({ where }),
    ]);
    return { businesses, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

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
    const country = clean(input.country, 2).toUpperCase() || 'BR';
    const activeProvider = businessProspectingManager.getActiveProvider();
    if (!activeProvider) throw new Error('PROSPECTING_NOT_CONFIGURED');

    if (mode === 'WEBSITE_CLIENTS') {
      const search = await websiteProspectorService.searchProspects({
        region: region || city,
        city: city || undefined,
        state: state || undefined,
        country,
        niche: segment || 'ALL',
        subniche: clean(input.subsegment, 100) || undefined,
        maxResults,
      });
      return {
        mode,
        objective: 'Encontrar empresas com oportunidade de criação ou melhoria de site',
        location: { city: city || null, region: region || null, state: state || null, country },
        segment: segment || 'ALL',
        ...search,
      };
    }

    const result = await businessProspectingManager.searchBusinesses({
      region: region || city,
      city: city || undefined,
      state: state || undefined,
      country,
      niche: segment,
      subniche: clean(input.subsegment, 100) || undefined,
      maxResults,
    });
    const provider = result.provider || activeProvider.name || 'UNKNOWN';
    const seen = new Set<string>();
    let created = 0;
    let updated = 0;
    let duplicates = 0;
    const businesses: any[] = [];

    for (const item of result.businesses || []) {
      const name = clean(item.name, 200);
      if (!name) continue;
      const businessCity = clean(item.city || city || region, 120);
      const phone = clean(item.phone, 60);
      const key = [normalize(name), normalize(businessCity), phone.replace(/\D/g, '')].join('|');
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);

      // Não deduplicar somente por nome/cidade: homônimos e filiais existem.
      // Priorizar telefone ou domínio; usar nome + endereço como fallback conservador.
      const candidates = await prisma.business.findMany({
        where: {
          city: businessCity ? { equals: businessCity } : undefined,
          state: state ? { equals: state } : undefined,
        },
        take: 100,
      });
      const normalizeText = (value: unknown) => String(value || '')
        .trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
      const normalizePhone = (value: unknown) => String(value || '').replace(/\D/g, '');
      const normalizeDomain = (value: unknown) => {
        const raw = typeof value === 'string' ? value.trim() : '';
        if (!raw) return '';
        try { return new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw).hostname.toLowerCase().replace(/^www\./, ''); }
        catch { return ''; }
      };
      const incomingPhone = normalizePhone(phone);
      const incomingDomain = normalizeDomain(item.website);
      const incomingAddress = normalizeText(item.address);
      const existing = candidates.find((candidate: any) => {
        const candidatePhone = normalizePhone(candidate.phone);
        const candidateDomain = normalizeDomain(candidate.website);
        if (incomingPhone && candidatePhone && incomingPhone === candidatePhone) return true;
        if (incomingDomain && candidateDomain && incomingDomain === candidateDomain) return true;
        return Boolean(incomingAddress) &&
          normalizeText(candidate.name) === normalizeText(name) &&
          normalizeText(candidate.address) === incomingAddress;
      }) || null;

      const data = {
        name,
        category: clean(item.category, 120) || null,
        address: clean(item.address, 240) || null,
        city: businessCity || null,
        state: clean(item.state || state, 60) || null,
        phone: phone || null,
        website: clean(item.website, 500) || null,
        segment,
        source: provider,
      };

      if (existing) {
        const updatedBusiness = await prisma.business.update({
          where: { id: existing.id },
          data: {
            name: data.name || existing.name,
            category: data.category || existing.category,
            address: data.address || existing.address,
            city: data.city || existing.city,
            state: data.state || existing.state,
            phone: data.phone || existing.phone,
            website: data.website || existing.website,
            segment,
            source: provider,
          },
        });
        updated++;
        duplicates++;
        businesses.push(updatedBusiness);
      } else {
        const createdBusiness = await prisma.business.create({ data });
        created++;
        businesses.push(createdBusiness);
      }
    }

    return {
      mode,
      objective: 'Encontrar empresas do segmento selecionado na região informada',
      location: { city: city || null, region: region || null, state: state || null, country },
      segment,
      provider,
      totalFound: result.businesses?.length || 0,
      requestedLimit: result.requestedLimit ?? maxResults,
      appliedLimit: result.appliedLimit ?? result.businesses?.length ?? 0,
      providerLimit: result.providerLimit ?? null,
      truncated: result.truncated ?? false,
      totalCreated: created,
      totalUpdated: updated,
      totalDuplicates: duplicates,
      businesses,
    };
  }
}

export const hunterProspectorService = new HunterProspectorService();
