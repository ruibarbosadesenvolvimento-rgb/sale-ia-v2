jest.mock('axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('dns/promises', () => ({ lookup: jest.fn() }));

import axios from 'axios';
import { lookup } from 'dns/promises';
import { safeHttpGet } from '../src/utils/safeHttpGet';

const mockAxios = axios as any;
const mockLookup = lookup as jest.Mock;

describe('safeHttpGet SSRF protection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    mockAxios.get.mockResolvedValue({ status: 200, headers: {}, data: '<html>ok</html>' });
  });

  it('rejects loopback and private literal addresses before making a request', async () => {
    await expect(safeHttpGet('http://127.0.0.1/')).rejects.toThrow('UNSAFE_TARGET_ADDRESS');
    await expect(safeHttpGet('http://10.0.0.1/')).rejects.toThrow('UNSAFE_TARGET_ADDRESS');
    expect(mockAxios.get).not.toHaveBeenCalled();
  });

  it('rejects a public hostname that resolves only to a private address', async () => {
    mockLookup.mockResolvedValue([{ address: '169.254.169.254', family: 4 }]);

    await expect(safeHttpGet('https://metadata.example/')).rejects.toThrow('UNSAFE_OR_UNRESOLVABLE_TARGET');
    expect(mockAxios.get).not.toHaveBeenCalled();
  });

  it('pins the HTTP connection to the validated public DNS result', async () => {
    const response = await safeHttpGet('https://example.com/');
    const [url, config] = mockAxios.get.mock.calls[0];
    let pinned: any;
    config.lookup('example.com', {}, (error: any, address: string, family: number) => {
      pinned = { error, address, family };
    });

    expect(url).toBe('https://example.com/');
    expect(config).toEqual(expect.objectContaining({ maxRedirects: 0, proxy: false }));
    expect(pinned).toEqual({ error: null, address: '93.184.216.34', family: 4 });
    expect(response.finalUrl).toBe('https://example.com/');
  });

  it('revalidates redirect targets and refuses redirects to loopback', async () => {
    mockAxios.get.mockResolvedValue({
      status: 302,
      headers: { location: 'https://127.0.0.1/admin' },
      data: '',
    });

    await expect(safeHttpGet('https://example.com/redirect')).rejects.toThrow('UNSAFE_TARGET_ADDRESS');
    expect(mockAxios.get).toHaveBeenCalledTimes(1);
  });

  it('does not follow HTTPS redirects down to HTTP', async () => {
    mockAxios.get.mockResolvedValue({
      status: 301,
      headers: { location: 'http://example.org/' },
      data: '',
    });

    await expect(safeHttpGet('https://example.com/redirect')).rejects.toThrow('UNSAFE_REDIRECT_DOWNGRADE');
    expect(mockAxios.get).toHaveBeenCalledTimes(1);
  });
});
