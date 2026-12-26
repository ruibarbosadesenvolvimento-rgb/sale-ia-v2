export function parseAIJsonObject<T extends object = Record<string, unknown>>(raw: string): T {
  const text = String(raw || '').trim()
    .replace(/^\`\`\`(?:json)?\s*/i, '')
    .replace(/\s*\`\`\`$/, '')
    .trim();
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T;
  } catch {}

  const start = text.indexOf('{');
  if (start < 0) throw new Error('AI_PROVIDER_INVALID_JSON');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, index + 1));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T;
        } catch {}
        throw new Error('AI_PROVIDER_INVALID_JSON');
      }
    }
  }
  throw new Error('AI_PROVIDER_INVALID_JSON');
}

export function cleanGeneratedText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

export function sanitizeGeneratedHtml(value: string): string {
  return String(value || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<(?:iframe|object|embed)\b[^>]*>[\s\S]*?<\/(?:iframe|object|embed)\s*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(?:href|src)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/<(?!\/?(?:h2|h3|p|ul|ol|li|strong|em|br)\b)[^>]*>/gi, '')
    .replace(/<(h2|h3|p|ul|ol|li|strong|em|br)\b[^>]*>/gi, '<$1>')
    .replace(/<\/(h2|h3|p|ul|ol|li|strong|em|br)\s*>/gi, '</$1>')
    .trim();
}

export function escapeHtmlAttribute(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
