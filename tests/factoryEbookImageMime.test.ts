import { imageExtensionForMimeType, uniqueGeneratedImageName } from '../src/modules/factory-ebook/services/gemini-image.service';

describe('Factory Ebook generated image MIME handling', () => {
  it('keeps PNG and JPEG file extensions aligned with the provider MIME type', () => {
    expect(imageExtensionForMimeType('image/png')).toBe('.png');
    expect(imageExtensionForMimeType('image/jpeg')).toBe('.jpg');
  });

  it('rejects unsupported or missing image MIME types', () => {
    expect(imageExtensionForMimeType('image/webp')).toBeNull();
    expect(imageExtensionForMimeType('text/plain')).toBeNull();
    expect(imageExtensionForMimeType(undefined)).toBeNull();
  });
});

describe('Factory Ebook generated image filename safety', () => {
  it('creates collision-resistant names without allowing path separators', () => {
    const first = uniqueGeneratedImageName('../cover image', 'id-one');
    const second = uniqueGeneratedImageName('../cover image', 'id-two');
    expect(first).not.toBe(second);
    expect(first).not.toContain('/');
    expect(first).not.toContain('\\\\');
    expect(first).toContain('cover-image');
  });

  it('uses a fallback when the supplied filename is empty', () => {
    expect(uniqueGeneratedImageName('', 'test-id')).toBe('ebook-image_test-id');
  });
});
