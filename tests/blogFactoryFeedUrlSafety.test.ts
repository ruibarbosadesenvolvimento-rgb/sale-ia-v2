import { validateBlogFeedUrl } from '../src/modules/blogFactory/blogFactory.service';

describe('Blog Factory feed URL safety', () => {
  it.each([
    'file:///etc/passwd',
    'http://localhost/feed.xml',
    'http://127.0.0.1/feed.xml',
    'http://10.0.0.8/feed.xml',
    'http://192.168.1.10/feed.xml',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/feed.xml',
    'https://user:password@example.com/feed.xml',
    'http://service.internal/feed.xml',
  ])('blocks unsafe feed URL %s', value => {
    expect(() => validateBlogFeedUrl(value)).toThrow();
  });

  it('accepts public HTTP and HTTPS feed URLs', () => {
    expect(validateBlogFeedUrl('https://news.example.com/rss.xml').hostname).toBe('news.example.com');
    expect(validateBlogFeedUrl('http://feeds.example.org/feed').protocol).toBe('http:');
  });
});
