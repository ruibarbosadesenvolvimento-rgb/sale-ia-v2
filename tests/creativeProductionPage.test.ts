import request from 'supertest';
import app from '../src/app';

describe('Creative Production Muse generation page', () => {
  it('exposes guarded Muse image and video generation controls', async () => {
    const response = await request(app).get('/creative-production');

    expect(response.status).toBe(200);
    expect(response.text).toContain('Gerar diretamente com Muse Image 2 e Muse Video 2');
    expect(response.text).toContain('/api/muse-media/images/generate');
    expect(response.text).toContain('/api/muse-media/videos');
    expect(response.text).toContain('Confirmo a geração paga desta solicitação.');
    expect(response.text).toContain('museDownloadVideo');
    expect(response.text).toContain('Importe-o na seção');
  });
});
