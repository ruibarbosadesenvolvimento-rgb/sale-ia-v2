import { Request, Response, NextFunction } from 'express';

describe('rateLimit bucket capacity', () => {
  it('preserves active blocked identities instead of evicting them under high-cardinality traffic', () => {
    jest.isolateModules(() => {
      const { rateLimit } = require('../src/middlewares/security');
      const middleware = rateLimit({ name: 'capacity-regression', windowMs: 60_000, limit: 1 });
      const invoke = (ip: string) => {
        const req = { ip } as Request;
        const response = {
          statusCode: 200,
          headers: {} as Record<string, string>,
          body: undefined as unknown,
          setHeader(name: string, value: string) { this.headers[name] = value; return this; },
          status(code: number) { this.statusCode = code; return this; },
          json(body: unknown) { this.body = body; return this; },
        };
        const next = jest.fn() as unknown as NextFunction;
        middleware(req, response as unknown as Response, next);
        return { response, next };
      };

      expect(invoke('blocked-client').next).toHaveBeenCalledTimes(1);
      expect(invoke('blocked-client').response.statusCode).toBe(429);

      for (let index = 0; index < 9_999; index += 1) {
        expect(invoke(`client-${index}`).next).toHaveBeenCalledTimes(1);
      }

      const overflow = invoke('new-client');
      expect(overflow.response.statusCode).toBe(503);
      expect(overflow.response.body).toEqual(expect.objectContaining({ error: 'RATE_LIMIT_CAPACITY' }));

      const stillBlocked = invoke('blocked-client');
      expect(stillBlocked.response.statusCode).toBe(429);
      expect(stillBlocked.response.body).toEqual(expect.objectContaining({ error: 'RATE_LIMITED' }));
    });
  }, 30_000);
});
