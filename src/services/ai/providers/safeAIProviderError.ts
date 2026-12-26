/**
 * Produces useful provider diagnostics without logging prompts, credentials,
 * response bodies, request headers, or raw exception messages.
 */
export function safeAIProviderError(error: unknown): string {
  if (!error || typeof error !== 'object') return 'unknown_error';
  const value = error as { status?: unknown; code?: unknown; type?: unknown; name?: unknown };
  const parts: string[] = [];
  if (typeof value.status === 'number' && Number.isInteger(value.status)) parts.push(`http=${value.status}`);
  for (const [key, raw] of [['code', value.code], ['type', value.type], ['name', value.name]] as const) {
    if (typeof raw === 'string' && /^[a-z0-9_.-]{1,64}$/i.test(raw)) parts.push(`${key}=${raw}`);
  }
  return parts.join(' ') || 'provider_error_without_safe_metadata';
}
