import request from 'supertest';
import app from '../src/app';

describe('Factory eBooks Muse image workflow', () => {
  it('exposes PDF assembly from approved Muse creative batches', async () => {
    const response = await request(app).get('/factory-ebook');

    expect(response.status).toBe(200);
    expect(response.text).toContain('Montar eBook com imagens aprovadas do Muse');
    expect(response.text).toContain('museEbookBatchId');
    expect(response.text).toContain('museEbookAssetIds');
    expect(response.text).toContain('/livro/gerar-com-imagens-muse');
  });
});
