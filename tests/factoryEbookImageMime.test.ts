import { imageExtensionForMimeType } from '../src/modules/factory-ebook/services/gemini-image.service';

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
