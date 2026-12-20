import { aiProviderManager } from '../../services/ai/aiProviderManager';
import { SocialBrand, SocialProduct } from '@prisma/client';

type EvidenceItem = { text: string; source: string; verifiedAt?: string };
export type GeneratedCreative = { title: string; caption: string; hashtags: string[]; contentType: 'TEXT' | 'IMAGE' | 'VIDEO'; claimsUsed: string[] };

function parseEvidence(value: string): EvidenceItem[] {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed)
      ? parsed.filter(item => item && typeof item.text === 'string' && item.text.trim() && typeof item.source === 'string' && item.source.trim())
      : [];
  } catch { return []; }
}

export async function generateCreative(input: {
  brand: SocialBrand;
  product?: SocialProduct | null;
  platform: string;
  angle: string;
}): Promise<GeneratedCreative> {
  const brandClaims = parseEvidence(input.brand.verifiedClaims);
  const productClaims = input.product ? parseEvidence(input.product.verifiedClaims) : [];
  const verifiedClaims = [...brandClaims, ...productClaims];
  const facts = [...parseEvidence(input.brand.facts), ...(input.product ? parseEvidence(input.product.facts) : [])];
  const response = await aiProviderManager.generate({
    jsonMode: true,
    temperature: 0.35,
    prompt: [
      'Create one draft social post in Brazilian Portuguese and return only JSON with title, caption, hashtags, contentType, claimsUsed.',
      'Never invent product attributes, guarantees, ingredients, safety claims, certifications, prices, availability, or benefits.',
      'Use a claim only when its exact text is in VERIFIED_CLAIMS; facts are context and are not approved claims.',
      'When VERIFIED_CLAIMS is empty, make a neutral brand-level draft and make no product-performance assertions.',
      'Return claimsUsed as an array of exact verified claim texts used. Keep hashtags modest and do not invent links.',
      `BRAND: ${input.brand.name}`,
      `PRODUCT: ${input.product?.name || 'none'}`,
      `PLATFORM: ${input.platform}`,
      `ANGLE: ${input.angle}`,
      `FACTS (context only): ${JSON.stringify(facts)}`,
      `VERIFIED_CLAIMS: ${JSON.stringify(verifiedClaims)}`,
    ].join('\n'),
  });
  if (!response) throw new Error('AI_PROVIDER_UNAVAILABLE');
  let parsed: any;
  try { parsed = JSON.parse(response); } catch { throw new Error('AI_RESPONSE_INVALID_JSON'); }
  const caption = String(parsed.caption || '').trim();
  if (!caption || caption.length > 5000) throw new Error('AI_RESPONSE_INVALID_CAPTION');
  const allowed = new Set(verifiedClaims.map(item => item.text));
  const claimsUsed = Array.isArray(parsed.claimsUsed) ? parsed.claimsUsed.map(String) : [];
  if (claimsUsed.some((claim: string) => !allowed.has(claim))) throw new Error('AI_RESPONSE_CONTAINS_UNVERIFIED_CLAIM_REFERENCE');
  const hashtags = Array.isArray(parsed.hashtags) ? parsed.hashtags.map(String).filter(Boolean).slice(0, 8) : [];
  const contentType = ['TEXT', 'IMAGE', 'VIDEO'].includes(String(parsed.contentType).toUpperCase()) ? String(parsed.contentType).toUpperCase() : 'TEXT';
  return { title: String(parsed.title || '').slice(0, 200), caption, hashtags, contentType: contentType as GeneratedCreative['contentType'], claimsUsed };
}
