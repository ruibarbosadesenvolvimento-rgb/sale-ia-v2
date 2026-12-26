import { parseCreativeResponse } from '../src/modules/social-media-factory/creative-generator';

describe('parseCreativeResponse', () => {
  it('parses a plain JSON response', () => {
    expect(parseCreativeResponse('{"caption":"Olá","hashtags":[]}')).toEqual({ caption: 'Olá', hashtags: [] });
  });

  it('parses JSON wrapped in a markdown code fence', () => {
    expect(parseCreativeResponse('```json\n{"caption":"Olá","hashtags":[]}\n```')).toEqual({ caption: 'Olá', hashtags: [] });
  });

  it('extracts a JSON object surrounded by provider commentary', () => {
    expect(parseCreativeResponse('Resultado:\n{"caption":"Olá {mundo}","hashtags":[]}\nFim.')).toEqual({ caption: 'Olá {mundo}', hashtags: [] });
  });

  it('rejects incomplete or invalid JSON', () => {
    expect(() => parseCreativeResponse('{"caption":')).toThrow('AI_RESPONSE_INVALID_JSON');
    expect(() => parseCreativeResponse('sem JSON')).toThrow('AI_RESPONSE_INVALID_JSON');
  });
});
