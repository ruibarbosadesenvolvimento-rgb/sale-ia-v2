export type CmsDraftResult = { id: number; link?: string; status?: string };

export async function sendWordPressDraft(input: { title: string; slug: string; excerpt: string; body: string }) {
  const baseUrl = process.env.BLOG_FACTORY_WORDPRESS_URL?.replace(/\/+$/, '');
  const username = process.env.BLOG_FACTORY_WORDPRESS_USERNAME;
  const appPassword = process.env.BLOG_FACTORY_WORDPRESS_APP_PASSWORD;
  if (!baseUrl || !username || !appPassword) throw new Error('WORDPRESS_NOT_CONFIGURED');

  let parsedBase: URL;
  try { parsedBase = new URL(baseUrl); } catch { throw new Error('WORDPRESS_INVALID_URL'); }
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  const isLocalHttp = parsedBase.protocol === 'http:' && localHosts.has(parsedBase.hostname.toLowerCase());
  if (parsedBase.username || parsedBase.password || parsedBase.search || parsedBase.hash ||
      (parsedBase.protocol !== 'https:' && !isLocalHttp)) {
    throw new Error('WORDPRESS_INVALID_URL');
  }

  const auth = Buffer.from(username + ':' + appPassword).toString('base64');
  const headers = { authorization: 'Basic ' + auth, 'content-type': 'application/json' };

  // Idempotency guard: reuse an existing post with the same slug before attempting POST.
  const lookupUrl = baseUrl + '/wp-json/wp/v2/posts?slug=' + encodeURIComponent(input.slug) + '&status=any&context=edit';
  const lookup = await fetch(lookupUrl, {
    method: 'GET',
    redirect: 'error',
    headers: { authorization: 'Basic ' + auth, accept: 'application/json' },
    signal: AbortSignal.timeout(15000)
  });
  if (!lookup.ok) throw new Error('WORDPRESS_LOOKUP_HTTP_' + lookup.status);
  const matches = await lookup.json() as CmsDraftResult[];
  if (Array.isArray(matches) && matches.length > 0 && Number.isFinite(Number(matches[0].id))) {
    if (matches[0].status !== 'draft') throw new Error('WORDPRESS_SLUG_ALREADY_USED');
    return matches[0];
  }

  const response = await fetch(baseUrl + '/wp-json/wp/v2/posts', {
    method: 'POST',
    redirect: 'error',
    headers,
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ title: input.title, slug: input.slug, excerpt: input.excerpt, content: input.body, status: 'draft' })
  });
  if (!response.ok) throw new Error('WORDPRESS_HTTP_' + response.status);
  const result = await response.json() as CmsDraftResult;
  if (!result.id) throw new Error('WORDPRESS_INVALID_RESPONSE');
  return result;
}

export async function publishWordPressPost(postId: number): Promise<CmsDraftResult> {
  if (!Number.isInteger(postId) || postId <= 0) throw new Error('WORDPRESS_POST_ID_INVALID');
  const baseUrl = process.env.BLOG_FACTORY_WORDPRESS_URL?.replace(/\/+$/, '');
  const username = process.env.BLOG_FACTORY_WORDPRESS_USERNAME;
  const appPassword = process.env.BLOG_FACTORY_WORDPRESS_APP_PASSWORD;
  if (!baseUrl || !username || !appPassword) throw new Error('WORDPRESS_NOT_CONFIGURED');

  let parsedBase: URL;
  try { parsedBase = new URL(baseUrl); } catch { throw new Error('WORDPRESS_INVALID_URL'); }
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  const isLocalHttp = parsedBase.protocol === 'http:' && localHosts.has(parsedBase.hostname.toLowerCase());
  if (parsedBase.username || parsedBase.password || parsedBase.search || parsedBase.hash ||
      (parsedBase.protocol !== 'https:' && !isLocalHttp)) throw new Error('WORDPRESS_INVALID_URL');

  const auth = Buffer.from(username + ':' + appPassword).toString('base64');
  const endpoint = baseUrl + '/wp-json/wp/v2/posts/' + postId;
  const lookup = await fetch(endpoint + '?context=edit', {
    method: 'GET',
    redirect: 'error',
    headers: { authorization: 'Basic ' + auth, accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!lookup.ok) throw new Error('WORDPRESS_LOOKUP_HTTP_' + lookup.status);
  const current = await lookup.json() as CmsDraftResult;
  if (Number(current.id) !== postId) throw new Error('WORDPRESS_INVALID_RESPONSE');
  if (current.status === 'publish') return current;
  if (current.status !== 'draft') throw new Error('WORDPRESS_POST_NOT_DRAFT');

  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { authorization: 'Basic ' + auth, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ status: 'publish' }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error('WORDPRESS_HTTP_' + response.status);
  const published = await response.json() as CmsDraftResult;
  if (Number(published.id) !== postId || published.status !== 'publish') throw new Error('WORDPRESS_PUBLISH_CONFIRMATION_MISSING');
  return published;
}
