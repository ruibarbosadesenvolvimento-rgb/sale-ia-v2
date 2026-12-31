export type KdpPaperType = 'BW_WHITE' | 'BW_CREAM' | 'COLOR';

export type KdpCoverInput = {
  trimSize: '6x9' | '8x10' | '8.5x11';
  pageCount: number;
  paperType: KdpPaperType;
};

const TRIM_SIZES: Record<KdpCoverInput['trimSize'], { width: number; height: number }> = {
  '6x9': { width: 6, height: 9 },
  '8x10': { width: 8, height: 10 },
  '8.5x11': { width: 8.5, height: 11 },
};

const SPINE_MULTIPLIERS: Record<KdpPaperType, number> = {
  BW_WHITE: 0.002252,
  BW_CREAM: 0.0025,
  COLOR: 0.002347,
};

const BLEED_INCHES = 0.125;
const INCHES_TO_MM = 25.4;

export function calculateKdpPaperbackCover(input: KdpCoverInput) {
  if (!input || !Object.prototype.hasOwnProperty.call(TRIM_SIZES, input.trimSize)) {
    throw new Error('KDP_COVER_TRIM_SIZE_UNSUPPORTED');
  }
  if (!Object.prototype.hasOwnProperty.call(SPINE_MULTIPLIERS, input.paperType)) {
    throw new Error('KDP_COVER_PAPER_TYPE_UNSUPPORTED');
  }
  if (!Number.isInteger(input.pageCount) || input.pageCount < 24 || input.pageCount > 828) {
    throw new Error('KDP_COVER_PAGE_COUNT_INVALID');
  }

  const trim = TRIM_SIZES[input.trimSize];
  const spineWidthInches = input.pageCount * SPINE_MULTIPLIERS[input.paperType];
  const coverWidthInches = BLEED_INCHES + trim.width + spineWidthInches + trim.width + BLEED_INCHES;
  const coverHeightInches = BLEED_INCHES + trim.height + BLEED_INCHES;

  return {
    provider: 'AMAZON_KDP',
    coverType: 'PAPERBACK_FULL_WRAP',
    trimSize: input.trimSize,
    pageCount: input.pageCount,
    paperType: input.paperType,
    bleedInches: BLEED_INCHES,
    spineWidthInches: Number(spineWidthInches.toFixed(4)),
    coverWidthInches: Number(coverWidthInches.toFixed(4)),
    coverHeightInches: Number(coverHeightInches.toFixed(4)),
    coverWidthMm: Number((coverWidthInches * INCHES_TO_MM).toFixed(2)),
    coverHeightMm: Number((coverHeightInches * INCHES_TO_MM).toFixed(2)),
    spineTextAllowed: input.pageCount >= 80,
    panels: {
      backCoverWidthInches: trim.width,
      spineWidthInches: Number(spineWidthInches.toFixed(4)),
      frontCoverWidthInches: trim.width,
    },
    warnings: [
      'Medidas calculadas pela fórmula pública KDP; confirme no Cover Calculator oficial antes do upload.',
      'A capa final deve ser um único PDF contínuo com contracapa, lombada e frente.',
      input.pageCount < 80 ? 'Não inclua texto na lombada para livros com menos de 80 páginas.' : 'Respeite a área segura da lombada e a variação de impressão.',
      'A disponibilidade do formato e do papel depende do marketplace, tinta e configuração escolhidos no KDP.',
    ],
  };
}
