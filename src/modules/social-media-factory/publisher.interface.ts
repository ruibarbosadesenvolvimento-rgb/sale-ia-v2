import { SocialAccount, SocialPost } from '@prisma/client';

export type SocialPlatform =
  | 'INSTAGRAM' | 'FACEBOOK' | 'TIKTOK' | 'YOUTUBE' | 'GOOGLE_BUSINESS' | 'PINTEREST'
  | 'LINKEDIN' | 'WHATSAPP';

export type PublishFailureKind = 'PERMANENT' | 'TRANSIENT' | 'UNKNOWN_DELIVERY' | 'INTEGRATION_REQUIRED';

export type SocialPublishResult = {
  status: 'PUBLISHED' | 'PROCESSING';
  externalPostId?: string;
  publishedUrl?: string;
  message: string;
};

export type SocialPublisherContext = {
  post: SocialPost;
  account: SocialAccount;
};

export interface SocialPublisherAdapter {
  platform: SocialPlatform;
  integration: 'AVAILABLE' | 'REQUIRED';
  publish(context: SocialPublisherContext): Promise<SocialPublishResult>;
  reconcile?(context: SocialPublisherContext): Promise<'PUBLISHED' | 'PROCESSING' | 'PERMANENT'>;
}

export class SocialPublisherError extends Error {
  readonly kind: PublishFailureKind;
  readonly httpStatus?: number;

  constructor(kind: PublishFailureKind, message: string, httpStatus?: number) {
    super(message);
    this.name = 'SocialPublisherError';
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

export function classifyHttpFailure(status: number): PublishFailureKind {
  if (status === 401 || status === 403) return 'PERMANENT';
  if (status === 408) return 'UNKNOWN_DELIVERY';
  if (status === 429 || status >= 500) return 'TRANSIENT';
  return 'PERMANENT';
}

export function transportFailure(error: unknown): SocialPublisherError {
  const message = error instanceof Error ? error.message : String(error || 'Provider transport timed out.');
  return new SocialPublisherError('UNKNOWN_DELIVERY', message.slice(0, 350));
}
