import { calculateKdpPaperbackCover } from '../src/modules/factory-ebook/services/kdp-cover-calculator.service';

describe('KDP paperback full-wrap cover dimensions', () => {
  it('calculates white-paper spine and full-wrap dimensions using the published KDP formula', () => {
    const result = calculateKdpPaperbackCover({ trimSize: '6x9', pageCount: 100, paperType: 'BW_WHITE' });
    expect(result).toMatchObject({
      spineWidthInches: 0.2252,
      coverWidthInches: 12.4752,
      coverHeightInches: 9.25,
      spineTextAllowed: true,
      panels: { backCoverWidthInches: 6, frontCoverWidthInches: 6 },
    });
  });

  it('uses the correct cream and color spine multipliers', () => {
    expect(calculateKdpPaperbackCover({ trimSize: '6x9', pageCount: 100, paperType: 'BW_CREAM' }).spineWidthInches).toBe(0.25);
    expect(calculateKdpPaperbackCover({ trimSize: '6x9', pageCount: 100, paperType: 'COLOR' }).spineWidthInches).toBe(0.2347);
  });

  it('does not allow spine text below 80 pages', () => {
    expect(calculateKdpPaperbackCover({ trimSize: '8x10', pageCount: 79, paperType: 'BW_WHITE' }).spineTextAllowed).toBe(false);
    expect(calculateKdpPaperbackCover({ trimSize: '8x10', pageCount: 80, paperType: 'BW_WHITE' }).spineTextAllowed).toBe(true);
  });

  it('rejects unsupported trim sizes, paper types and page counts', () => {
    expect(() => calculateKdpPaperbackCover({ trimSize: '5x8' as any, pageCount: 100, paperType: 'BW_WHITE' })).toThrow('KDP_COVER_TRIM_SIZE_UNSUPPORTED');
    expect(() => calculateKdpPaperbackCover({ trimSize: '6x9', pageCount: 100, paperType: 'GLOSSY' as any })).toThrow('KDP_COVER_PAPER_TYPE_UNSUPPORTED');
    expect(() => calculateKdpPaperbackCover({ trimSize: '6x9', pageCount: 23, paperType: 'BW_WHITE' })).toThrow('KDP_COVER_PAGE_COUNT_INVALID');
    expect(() => calculateKdpPaperbackCover({ trimSize: '6x9', pageCount: 100.5, paperType: 'BW_WHITE' })).toThrow('KDP_COVER_PAGE_COUNT_INVALID');
  });
});
