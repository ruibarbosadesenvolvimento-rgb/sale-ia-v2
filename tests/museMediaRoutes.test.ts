import axios from 'axios';
import { Readable } from 'node:stream';
import request from 'supertest';
import app from '../src/app';

describe('Muse media video download lifecycle', () => {
  const originalAdminKey = process.env.SALE_IA_ADMIN_KEY;
  const originalMetaKey = process.env.META_MODEL_API_KEY;
  const originalEnabled = process.env.MUSE_MEDIA_GENERATION_ENABLED;
  const originalBaseUrl = process.env.META_MODEL_API_BASE_URL;

  beforeEach(() => {
    process.env.SALE_IA_ADMIN_KEY = 'muse-media-test-secret';
    process.env.META_MODEL_API_KEY = 'meta-test-key';
    process.env.MUSE_MEDIA_GENERATION_ENABLED = 'true';
    process.env.META_MODEL_API_BASE_URL = 'https://api.meta.ai/v1';
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (originalAdminKey === undefined) delete process.env.SALE_IA_ADMIN_KEY;
    else process.env.SALE_IA_ADMIN_KEY = originalAdminKey;
    if (originalMetaKey === undefined) delete process.env.META_MODEL_API_KEY;
    else process.env.META_MODEL_API_KEY = originalMetaKey;
    if (originalEnabled === undefined) delete process.env.MUSE_MEDIA_GENERATION_ENABLED;
    else process.env.MUSE_MEDIA_GENERATION_ENABLED = originalEnabled;
    if (originalBaseUrl === undefined) delete process.env.META_MODEL_API_BASE_URL;
    else process.env.META_MODEL_API_BASE_URL = originalBaseUrl;
  });

  it('does not request MP4 content while a video is queued', async () => {
    const get = jest.spyOn(axios, 'get').mockResolvedValueOnce({ data: { status: 'queued' } } as any);

    const response = await request(app)
      .get('/api/muse-media/videos/video_queued123/content')
      .set('x-sale-ia-admin-key', 'muse-media-test-secret');

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ success: false, error: 'MUSE_VIDEO_NOT_READY', status: 'queued' });
    expect(get).toHaveBeenCalledTimes(1);
    expect(String(get.mock.calls[0][0])).not.toContain('/content');
  });

  it('does not request MP4 content when Muse reports a failed generation', async () => {
    const get = jest.spyOn(axios, 'get').mockResolvedValueOnce({ data: { status: 'failed' } } as any);

    const response = await request(app)
      .get('/api/muse-media/videos/video_failed123/content')
      .set('x-sale-ia-admin-key', 'muse-media-test-secret');

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ success: false, error: 'MUSE_VIDEO_GENERATION_FAILED', status: 'failed' });
    expect(get).toHaveBeenCalledTimes(1);
    expect(String(get.mock.calls[0][0])).not.toContain('/content');
  });

  it('downloads the MP4 only after Muse reports completed', async () => {
    const stream = Readable.from([Buffer.from('test-mp4-content')]);
    const get = jest.spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: { status: 'completed' } } as any)
      .mockResolvedValueOnce({ data: stream } as any);

    const response = await request(app)
      .get('/api/muse-media/videos/video_ready123/content')
      .set('x-sale-ia-admin-key', 'muse-media-test-secret');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('video/mp4');
    expect(response.headers['content-disposition']).toContain('video_ready123.mp4');
    expect(get).toHaveBeenCalledTimes(2);
    expect(String(get.mock.calls[0][0])).toBe('https://api.meta.ai/v1/videos/video_ready123');
    expect(String(get.mock.calls[1][0])).toBe('https://api.meta.ai/v1/videos/video_ready123/content');
  });

  it('keeps the download route protected by administrative authentication', async () => {
    const get = jest.spyOn(axios, 'get');
    const response = await request(app).get('/api/muse-media/videos/video_ready123/content');

    expect(response.status).toBe(401);
    expect(get).not.toHaveBeenCalled();
  });
});
