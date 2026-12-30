import request from 'supertest';
import app from '../src/app';

describe('RB-Factory-Social-Media routes', () => {
  const originalKey = process.env.SALE_IA_ADMIN_KEY;

  beforeEach(() => {
    process.env.SALE_IA_ADMIN_KEY = 'social-media-test-secret';
  });

  afterAll(() => {
    if (originalKey === undefined) delete process.env.SALE_IA_ADMIN_KEY;
    else process.env.SALE_IA_ADMIN_KEY = originalKey;
  });

  it('serves the Social Media Factory dashboard', async () => {
    const response = await request(app).get('/social-media-factory');
    expect(response.status).toBe(200);
    expect(response.text).toContain('Social Media Factory IA');
    expect(response.text).toContain('5 conteúdos por dia em cada canal selecionado');
    expect(response.text).toContain('09:00,11:30,14:00,16:30,19:00');
    expect(response.text).toContain('postsPerDay:5');
    expect(response.text).toContain('publicationSettings:{enabled:scheduleEnabled,postsPerDay:5,times,weekdays:[1,2,3,4,5,6,7],platforms}');
    expect(response.text).toContain("data-auto-platform");
  });

  it('rejects protected API requests without the administrative key', async () => {
    const response = await request(app).get('/api/social-media-factory/status');
    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Acesso não autorizado.');
  });

  it('rejects an incorrect administrative key before accessing data', async () => {
    const response = await request(app)
      .get('/api/social-media-factory/status')
      .set('x-sale-ia-admin-key', 'incorrect-secret');
    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Acesso não autorizado.');
  });

  it('protects Auto Post Engine routes with the existing administrative key', async () => {
    const response = await request(app).get('/api/social-media-factory/posting/initial-brands');
    expect(response.status).toBe(401);
  });

  it('exposes the Práticos initial brand with no products or unverified claims', async () => {
    const response = await request(app)
      .get('/api/social-media-factory/posting/initial-brands')
      .set('x-sale-ia-admin-key', 'social-media-test-secret');
    expect(response.status).toBe(200);
    expect(response.body.brands[0].brand.name).toBe('Práticos Produtos de Limpeza');
    expect(response.body.brands[0].brand.products).toEqual([]);
    expect(response.body.brands[0].brand.verifiedClaims).toEqual([]);
  });

  it('keeps creative generation disabled by default', async () => {
    const wasEnabled = process.env.SOCIAL_POSTING_ENGINE_ENABLED;
    delete process.env.SOCIAL_POSTING_ENGINE_ENABLED;
    const response = await request(app)
      .post('/api/social-media-factory/posting/jobs/job-test/generate')
      .set('x-sale-ia-admin-key', 'social-media-test-secret');
    if (wasEnabled !== undefined) process.env.SOCIAL_POSTING_ENGINE_ENABLED = wasEnabled;
    expect(response.status).toBe(503);
    expect(response.body.error).toBe('ENGINE_DISABLED');
  });
});
