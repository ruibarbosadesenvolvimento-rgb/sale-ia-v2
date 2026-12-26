import { safeAIProviderError } from '../src/services/ai/providers/safeAIProviderError';

describe('safeAIProviderError', () => {
  it('keeps safe HTTP status and provider error identifiers', () => {
    expect(safeAIProviderError({
      status: 429,
      code: 'rate_limit_exceeded',
      type: 'requests',
      name: 'APIError',
      message: 'must not be logged'
    })).toBe('http=429 code=rate_limit_exceeded type=requests name=APIError');
  });

  it('does not expose raw error messages or arbitrary values', () => {
    expect(safeAIProviderError({
      status: 401,
      message: 'Bearer secret-token-value'
    })).toBe('http=401');
  });

  it('handles unknown errors safely', () => {
    expect(safeAIProviderError(new Error('sensitive details'))).toBe('name=Error');
    expect(safeAIProviderError(null)).toBe('unknown_error');
  });
});
