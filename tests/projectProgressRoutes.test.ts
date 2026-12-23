import express from 'express';
import request from 'supertest';
import fs from 'fs';
import path from 'path';

process.env.SALE_IA_ADMIN_KEY = 'progress-route-test-key';
jest.mock('../src/services/projectProgressService', () => ({
  projectProgressService: {
    snapshot: jest.fn().mockResolvedValue({ technicalPercent: 64, operationalPercent: 20, overallPercent: 42, remainingPercent: 58, modules: [], history: [] }),
    history: jest.fn().mockResolvedValue([]),
  },
}));

import dashboardRoutes from '../src/routes/dashboardRoutes';
const app = express();
app.use('/dashboard', dashboardRoutes);

describe('Central dashboard project progress routes', () => {
  it('provides navigation to the existing social/blog pages and API-only module status cards', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'public/dashboard/index.html'), 'utf8');
    for (const href of ['/social-media-factory', '/blog-factory.html', '#progress-factory-ebooks', '#progress-tiktok', '#progress-checkout-pix', '#progress-shared-infrastructure']) {
      expect(html).toContain(href);
    }
  });

  it('requires administrative authorization for progress and history', async () => {
    expect((await request(app).get('/dashboard/progress')).status).toBe(401);
    expect((await request(app).get('/dashboard/progress/history')).status).toBe(401);
  });

  it('returns the measured progress to an authenticated administrator', async () => {
    const response = await request(app).get('/dashboard/progress').set('x-sale-ia-admin-key', 'progress-route-test-key');
    expect(response.status).toBe(200);
    expect(response.body.data.overallPercent).toBe(42);
  });

  it('supports querying historical measurements', async () => {
    const response = await request(app).get('/dashboard/progress/history?limit=20').set('x-sale-ia-admin-key', 'progress-route-test-key');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
  });
});
