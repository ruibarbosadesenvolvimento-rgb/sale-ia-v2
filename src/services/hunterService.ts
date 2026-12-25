import { prisma } from '../modules/mercadoLivre/lib/prisma';
import { salesPlatformService } from './salesPlatformService';
import { GoogleGenAI } from '@google/genai';
import { websiteProspectorService } from './prospecting/websiteProspectorService';

let initialized = false;

async function init() {
  if (initialized) return;
  await (prisma as any).$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "HunterOpportunity" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "title" TEXT NOT NULL,
      "category" TEXT,
      "market" TEXT,
      "description" TEXT,
      "demandScore" REAL NOT NULL DEFAULT 0,
      "growthScore" REAL NOT NULL DEFAULT 0,
      "monetizationScore" REAL NOT NULL DEFAULT 0,
      "marginScore" REAL NOT NULL DEFAULT 0,
      "competitionScore" REAL NOT NULL DEFAULT 0,
      "acquisitionScore" REAL NOT NULL DEFAULT 0,
      "capitalScore" REAL NOT NULL DEFAULT 0,
      "speedScore" REAL NOT NULL DEFAULT 0,
      "evidenceScore" REAL NOT NULL DEFAULT 0,
      "totalScore" REAL NOT NULL DEFAULT 0,
      "stage" TEXT NOT NULL DEFAULT 'SIGNAL',
      "recommendedTest" TEXT,
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS "HunterEvidence" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "opportunityId" TEXT NOT NULL,
      "sourceUrl" TEXT,
      "sourceName" TEXT,
      "claim" TEXT NOT NULL,
      "evidenceType" TEXT,
      "strength" REAL NOT NULL DEFAULT 0,
      "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS "DropshipSupplier" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "name" TEXT NOT NULL,
      "companyDocument" TEXT,
      "website" TEXT,
      "contactName" TEXT,
      "email" TEXT,
      "phone" TEXT,
      "city" TEXT,
      "state" TEXT,
      "acceptsDropshipping" INTEGER NOT NULL DEFAULT 0,
      "issuesInvoice" INTEGER NOT NULL DEFAULT 0,
      "neutralPackaging" INTEGER NOT NULL DEFAULT 0,
      "hasTracking" INTEGER NOT NULL DEFAULT 0,
      "returnPolicy" TEXT,
      "shippingSlaDays" INTEGER,
      "notes" TEXT,
      "status" TEXT NOT NULL DEFAULT 'DISCOVERED',
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS "DropshipProduct" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "supplierId" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "sku" TEXT,
      "sourceUrl" TEXT,
      "costPrice" REAL NOT NULL DEFAULT 0,
      "salePrice" REAL,
      "marketplaceFees" REAL NOT NULL DEFAULT 0,
      "shippingCost" REAL NOT NULL DEFAULT 0,
      "taxCost" REAL NOT NULL DEFAULT 0,
      "expectedMargin" REAL NOT NULL DEFAULT 0,
      "stock" INTEGER,
      "category" TEXT,
      "status" TEXT NOT NULL DEFAULT 'REVIEW',
      "notes" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  initialized = true;
}

function id(){ return cryptoRandom(); }
function cryptoRandom(){ return Math.random().toString(36).slice(2)+Date.now().toString(36); }
function n(v:any){ const x=Number(v); return Number.isFinite(x)?x:0; }
function clamp(x:number){ return Math.max(0,Math.min(100,x)); }

export const hunterService = {
  async dashboard() {
    await init();
    const [o,s,p] = await Promise.all([
      (prisma as any).$queryRawUnsafe('SELECT COUNT(*) as count FROM "HunterOpportunity"'),
      (prisma as any).$queryRawUnsafe('SELECT COUNT(*) as count FROM "DropshipSupplier"'),
      (prisma as any).$queryRawUnsafe('SELECT COUNT(*) as count FROM "DropshipProduct"')
    ]);
    return { opportunities:Number(o[0]?.count||0), suppliers:Number(s[0]?.count||0), products:Number(p[0]?.count||0), mode:'EVIDENCE_FIRST_SUPERVISED' };
  },
  async listOpportunities() {
    await init();
    return (prisma as any).$queryRawUnsafe('SELECT * FROM "HunterOpportunity" ORDER BY totalScore DESC, createdAt DESC LIMIT 200');
  },
  async createOpportunity(input:any) {
    await init();
    const scores=['demandScore','growthScore','monetizationScore','marginScore','competitionScore','acquisitionScore','capitalScore','speedScore','evidenceScore'].map(k=>clamp(n(input[k])));
    const total = Math.round((scores[0]*.14+scores[1]*.14+scores[2]*.14+scores[3]*.14+scores[4]*.10+scores[5]*.10+scores[6]*.08+scores[7]*.06+scores[8]*.10)*100)/100;
    const stage = total >= 75 ? 'VALIDATABLE' : total >= 55 ? 'OPPORTUNITY' : 'SIGNAL';
    const values=[id(),String(input.title||'Oportunidade sem título'),input.category||null,input.market||null,input.description||null,...scores,total,stage,input.recommendedTest||'Teste pequeno de aquisição e conversão',input.status||'ACTIVE'];
    await (prisma as any).$executeRawUnsafe(`INSERT INTO "HunterOpportunity" ("id","title","category","market","description","demandScore","growthScore","monetizationScore","marginScore","competitionScore","acquisitionScore","capitalScore","speedScore","evidenceScore","totalScore","stage","recommendedTest","status") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,...values);
    return (prisma as any).$queryRawUnsafe('SELECT * FROM "HunterOpportunity" WHERE id=?',values[0]);
  },
  async addEvidence(opportunityId:string,input:any) {
    await init();
    const opportunity = await (prisma as any).$queryRawUnsafe(
      'SELECT id FROM "HunterOpportunity" WHERE id=? LIMIT 1', opportunityId
    );
    if (!opportunity?.[0]) throw new Error('HUNTER_OPPORTUNITY_NOT_FOUND');
    const claim = String(input.claim || '').trim();
    if (!claim || claim.length > 2000) throw new Error('HUNTER_EVIDENCE_CLAIM_REQUIRED');
    const sourceUrl = input.sourceUrl ? String(input.sourceUrl).trim() : '';
    if (sourceUrl) {
      try {
        const parsed = new URL(sourceUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol');
      } catch {
        throw new Error('HUNTER_EVIDENCE_URL_INVALID');
      }
    }
    const strength=clamp(input.strength === undefined ? 50 : n(input.strength));
    const ev=[id(),opportunityId,sourceUrl || null,String(input.sourceName || '').trim() || null,claim,input.evidenceType||'WEB',strength];
    await (prisma as any).$executeRawUnsafe(`INSERT INTO "HunterEvidence" ("id","opportunityId","sourceUrl","sourceName","claim","evidenceType","strength") VALUES (?,?,?,?,?,?,?)`,...ev);
    const rows=await (prisma as any).$queryRawUnsafe('SELECT AVG(strength) as avg FROM "HunterEvidence" WHERE opportunityId=?',opportunityId);
    await (prisma as any).$executeRawUnsafe('UPDATE "HunterOpportunity" SET evidenceScore=?, updatedAt=CURRENT_TIMESTAMP WHERE id=?',Number(rows[0]?.avg||0),opportunityId);
    return (prisma as any).$queryRawUnsafe('SELECT * FROM "HunterEvidence" WHERE id=?',ev[0]);
  },
  async suppliers() { await init(); return (prisma as any).$queryRawUnsafe('SELECT * FROM "DropshipSupplier" ORDER BY createdAt DESC LIMIT 500'); },
  async createSupplier(input:any) {
    await init();
    const v=[id(),String(input.name||'Fornecedor'),input.companyDocument||null,input.website||null,input.contactName||null,input.email||null,input.phone||null,input.city||null,input.state||null,input.acceptsDropshipping?1:0,input.issuesInvoice?1:0,input.neutralPackaging?1:0,input.hasTracking?1:0,input.returnPolicy||null,input.shippingSlaDays==null?null:n(input.shippingSlaDays),input.notes||null,input.status||'DISCOVERED'];
    await (prisma as any).$executeRawUnsafe(`INSERT INTO "DropshipSupplier" ("id","name","companyDocument","website","contactName","email","phone","city","state","acceptsDropshipping","issuesInvoice","neutralPackaging","hasTracking","returnPolicy","shippingSlaDays","notes","status") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,...v);
    return (prisma as any).$queryRawUnsafe('SELECT * FROM "DropshipSupplier" WHERE id=?',v[0]);
  },
  async products() { await init(); return (prisma as any).$queryRawUnsafe('SELECT p.*, s.name supplierName FROM "DropshipProduct" p JOIN "DropshipSupplier" s ON s.id=p.supplierId ORDER BY p.expectedMargin DESC, p.createdAt DESC LIMIT 500'); },
  async createProduct(input:any) {
    await init();
    const cost=n(input.costPrice), sale=n(input.salePrice), fees=n(input.marketplaceFees), shipping=n(input.shippingCost), tax=n(input.taxCost);
    const margin=sale>0 ? ((sale-cost-fees-shipping-tax)/sale)*100 : 0;
    const v=[id(),String(input.supplierId||''),String(input.name||'Produto'),input.sku||null,input.sourceUrl||null,cost,sale||null,fees,shipping,tax,Math.round(margin*100)/100,input.stock==null?null:n(input.stock),input.category||null,margin>=20?'CANDIDATE':'REVIEW',input.notes||null];
    await (prisma as any).$executeRawUnsafe(`INSERT INTO "DropshipProduct" ("id","supplierId","name","sku","sourceUrl","costPrice","salePrice","marketplaceFees","shippingCost","taxCost","expectedMargin","stock","category","status","notes") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,...v);
    return (prisma as any).$queryRawUnsafe('SELECT * FROM "DropshipProduct" WHERE id=?',v[0]);
  },
  async supplierChecklist(id:string) {
    await init();
    const rows=await (prisma as any).$queryRawUnsafe('SELECT * FROM "DropshipSupplier" WHERE id=?',id);
    if(!rows[0]) throw new Error('SUPPLIER_NOT_FOUND');
    const s=rows[0];
    const checks={acceptsDropshipping:Boolean(s.acceptsDropshipping),issuesInvoice:Boolean(s.issuesInvoice),neutralPackaging:Boolean(s.neutralPackaging),hasTracking:Boolean(s.hasTracking),returnPolicy:Boolean(s.returnPolicy),shippingSla:Boolean(s.shippingSlaDays)};
    const passed=Object.values(checks).filter(Boolean).length;
    return {supplier:s,checks,score:Math.round((passed/Object.keys(checks).length)*100),decision:passed>=5?'READY_FOR_HUMAN_PARTNERSHIP_REVIEW':'NEEDS_VERIFICATION'};
  },
  async researchMarket(input:any) {
    await init();
    const mode = String(input.mode || 'MARKET_OPPORTUNITY').trim().toUpperCase();

    // Hunter Prospector: both client-acquisition modes use the existing,
    // deduplicating business-prospecting pipeline and its configured providers.
    if (mode === 'WEBSITE_CLIENTS' || mode === 'SEGMENT_CLIENTS') {
      const niche = String(input.segment || input.niche || '').trim();
      const region = String(input.region || '').trim();
      const city = String(input.city || '').trim();
      const state = String(input.state || '').trim();
      if (!niche) throw new Error('HUNTER_SEGMENT_REQUIRED');
      if (!region && !city) throw new Error('HUNTER_REGION_REQUIRED');
      const requested = Number(input.maxResults ?? 50);
      const maxResults = Number.isFinite(requested)
        ? Math.max(1, Math.min(100, Math.floor(requested)))
        : 50;
      const result = await websiteProspectorService.searchProspects({
        niche,
        region: region || city,
        city: city || undefined,
        state: state || undefined,
        country: 'BR',
        subniche: String(input.subniche || '').trim() || undefined,
        maxResults,
      });
      return {
        mode,
        searchId: result.searchId,
        totalFound: result.totalFound,
        totalQualified: result.totalQualified,
        totalCreated: result.totalCreated ?? 0,
        totalUpdated: result.totalUpdated ?? 0,
        totalDuplicates: result.totalDuplicates ?? 0,
        totalAudited: result.totalAudited ?? 0,
        failedNiches: result.failedNiches ?? [],
        provider: 'CONFIGURED_BUSINESS_PROSPECTING',
        message: mode === 'WEBSITE_CLIENTS'
          ? 'Pesquisa concluída; priorize empresas sem site ou com site que precisa de melhorias.'
          : 'Pesquisa de empresas concluída para o segmento e região informados.',
      };
    }

    if (mode !== 'MARKET_OPPORTUNITY') {
      throw new Error('HUNTER_MODE_INVALID');
    }
    const apiKey = process.env.GEMINI_API_KEY || '';
    if (!apiKey) throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
    const ai = new GoogleGenAI({ apiKey });
    const market = String(input.market || input.niche || 'oportunidades digitais e serviços B2B no Brasil');
    const region = String(input.region || 'Brasil');
    const objective = String(input.objective || 'encontrar oportunidades reais que possam ser testadas com baixo capital');
    const prompt = [
      'Pesquise a web em tempo real e aja como analista de oportunidades do SALE-IA-V2.',
      'Não invente dados. Diferencie evidência de interpretação.',
      'Procure sinais concretos de demanda, crescimento, monetização, margem, aquisição, concorrência e velocidade de teste.',
      'Priorize fontes primárias, marketplaces, dados de empresas, páginas de preços, pesquisas, notícias e documentação oficial.',
      'Não recomende atividades ilegais, enganosas ou que dependam de burlar políticas de plataformas.',
      'Retorne JSON puro com: title, category, market, description, demandScore, growthScore, monetizationScore, marginScore, competitionScore, acquisitionScore, capitalScore, speedScore, recommendedTest, evidence [{sourceName,sourceUrl,claim,strength,evidenceType}].',
      'Scores são hipóteses analíticas de 0 a 100 e devem ser conservadores.',
      'Mercado: '+market,
      'Região: '+region,
      'Objetivo: '+objective
    ].join('\n');
    const interaction = await (ai as any).interactions.create({
      model: process.env.HUNTER_AI_MODEL || process.env.GEMINI_MODEL || 'gemini-3.6-flash',
      input: prompt,
      tools: [{ type: 'google_search' }],
      system_instruction: 'Você é um pesquisador de mercado evidence-first. Nunca trate uma hipótese como fato. Inclua somente URLs que realmente apareceram nos resultados de pesquisa.'
    });
    const raw = String(interaction?.output_text || '').trim();
    const cleaned = raw.replace(/^\`\`\`json/i,'').replace(/\`\`\`$/,'').trim();
    let result:any;
    try { result = JSON.parse(cleaned); } catch { throw new Error('HUNTER_AI_INVALID_JSON'); }
    const opportunity = await this.createOpportunity(result);
    const opportunityId = opportunity[0]?.id || opportunity.id;
    const evidence = Array.isArray(result.evidence) ? result.evidence.slice(0,20) : [];
    for (const ev of evidence) {
      if (!ev?.claim) continue;
      await this.addEvidence(opportunityId, {
        sourceName: ev.sourceName || 'Web',
        sourceUrl: ev.sourceUrl || null,
        claim: String(ev.claim),
        strength: n(ev.strength || 50),
        evidenceType: ev.evidenceType || 'WEB_SEARCH'
      });
    }
    const sources:any[] = [];
    for (const step of (interaction?.steps || [])) {
      if (step?.type === 'model_output') {
        for (const block of (step?.content || [])) {
          for (const annotation of (block?.annotations || [])) {
            if (annotation?.type === 'url_citation') sources.push({title:annotation.title || '',url:annotation.url || ''});
          }
        }
      }
    }
    return { opportunityId, opportunity, evidenceCount: evidence.length, citations: sources };
  },
  async platformBootstrap(){ return salesPlatformService.bootstrap(); }
};
