# Social Auto Post Engine — runbook

## Architecture and data ownership

The engine extends the existing Social Media Factory. `SocialWorkspace` is the tenant boundary; brands and social products belong to a workspace/brand. Social product rows are separate from the existing commercial `Product` catalog and can optionally point to a catalog row through `catalogProductId`.

Each `SocialPostJob` stores a required `socialAccountId`, one linked `SocialPost`, and a unique database `idempotencyKey`. BullMQ uses `social-post-{jobId}` as its queue job ID. Job creation and post creation, approval, locking, and result persistence use Prisma transactions. Approval records the approver, timestamp, content snapshot, and SHA-256 content hash. The worker rechecks that snapshot before any provider call.

Existing adapters are reused for Facebook, Instagram, TikTok, YouTube, Google Business, and Pinterest. LinkedIn and WhatsApp have explicit `INTEGRATION_REQUIRED` stubs; no success is fabricated. The old Product catalog, sales, support, and commercial WhatsApp routes are not repurposed.

## SQLite migration

Migration `20261220110000_social_auto_post_engine` adds `SocialBrand`, `SocialProduct`, `SocialPostJob`, and `SocialPostMetric`. It creates new tables and indexes only. It does not alter or delete existing rows. Review the SQL and take the normal application backup before running `npx prisma migrate deploy` in an authorized target environment. The migration has not been run against the existing local database by this implementation task.

## Required configuration

The engine is disabled unless all relevant flags are enabled explicitly:

```env
SOCIAL_POSTING_ENGINE_ENABLED=false
SOCIAL_POSTING_SCHEDULER_ENABLED=false
SOCIAL_POSTING_WORKER_ENABLED=false
SOCIAL_POSTING_WORKER_CONCURRENCY=2
REDIS_URL=redis://localhost:6379
```

Draft generation reuses `WEBSITE_AI_PROVIDER_ORDER` and the existing Gemini, Qwen, or OpenAI environment configuration. Publishing still requires the existing OAuth app credentials, `SOCIAL_MEDIA_TOKEN_ENCRYPTION_KEY`, account authorization, and media settings required by each adapter. Do not put credentials in the notebook or Git.

## Initial company

Run `npm run social:seed-praticos` only after the migration is applied and the intended database is selected. It idempotently creates the SocialWorkspace and SocialBrand for **Práticos Produtos de Limpeza** with `facts: []`, `verifiedClaims: []`, and `products: []`. It does not add a commercial `Product`, claims, or product attributes. This seed command was not run as part of implementation.

Facts and verified claims submitted through the API must include both `text` and `source`. The generator receives facts as context only and can cite product/company claims only from the verified-claims list. A person remains responsible for verifying the source before entering a claim.

## Gradual activation

1. Apply the migration and run typecheck, build, and the focused Jest suite.
2. Configure Redis and provider OAuth credentials in the secret manager; connect one explicitly selected SocialAccount per target job. Do not enable automatic posting yet.
3. Seed the initial brand and review its empty facts, claims, and products. Add only documented evidence.
4. Keep all three `SOCIAL_POSTING_*` flags false. Create a draft job using an explicit `socialAccountId` and `Idempotency-Key`; generate/review its content; then approve with `approvedBy`.
5. Enable `SOCIAL_POSTING_ENGINE_ENABLED=true` and `SOCIAL_POSTING_SCHEDULER_ENABLED=true` while leaving the worker flag false. Confirm the queue remains idle and review approved jobs.
6. Start the independent worker with `SOCIAL_POSTING_WORKER_ENABLED=true` and `npm run worker:social-posting`. Begin with concurrency 1 and one approved post to one authorized account.
7. Review the provider result and audit log before increasing concurrency or adding accounts/platforms.

`PROCESSING` is never republished. A stale provider request without a definite result becomes `UNKNOWN_DELIVERY`; the worker does not retry it. Reconcile through the provider when supported, or use the protected manual reconciliation endpoint with evidence. A manual “not delivered” decision explicitly authorizes the bounded retry path. `PERMANENT` jobs are not selected by the scheduler; HTTP 401/403 are permanent. `TRANSIENT` errors use a maximum of three attempts with capped exponential delay.

## HTTP routes

All routes below are mounted under `/api/social-media-factory/posting` and inherit the existing `SALE_IA_ADMIN_KEY` middleware:

- `GET/POST /brands`, `PATCH/DELETE /brands/:brandId`
- `GET/POST /brands/:brandId/products`, `PATCH/DELETE /products/:productId`
- `POST /accounts/stub` for LinkedIn/WhatsApp placeholders only
- `GET/POST /jobs`, `PATCH /jobs/:jobId/draft`
- `POST /jobs/:jobId/generate`, `/approve`, `/metrics`, `/reconcile`
- `GET /initial-brands` for the checked-in initial brand configuration

Delete endpoints deactivate records instead of deleting them. Manual metric records require a source and are never generated or claimed as provider data by the engine.

## Daily brand schedule

- `publicationSettings.times` defines the five local wall-clock slots configured in the Social Media Factory panel.
- At each configured slot, the scheduler creates one draft for every selected platform with an eligible authorized account; it no longer rotates a single platform through the time slots.
- When a workspace has multiple eligible accounts for the same platform, the earliest-created account is selected deterministically to avoid duplicate network drafts.
- Five configured slots therefore produce five drafts per selected network per day (up to 30 per brand when all six supported networks are selected).
- Draft generation is idempotent per brand, local date, slot and social account. A provider/AI failure for one account is logged and does not stop other selected networks.
- These are drafts only. Existing human approval, OAuth, TikTok consent, queue and delivery-reconciliation controls remain in force.

## Operational limitations

- Metrics optimization uses recorded engagement snapshots; there is no new provider metrics-ingestion integration in this phase. Without enough observations, angle selection rotates and reports that basis.
- TikTok has a provider status reconciliation adapter. Other platforms without status lookup require manual delivery reconciliation after an ambiguous request.
- LinkedIn and WhatsApp publishing are intentionally unavailable until separate provider integration, scopes, credentials, and tests exist.
- Do not enable provider publishing while `SOCIAL_MEDIA_DRY_RUN=true`; the new worker treats dry-run as `INTEGRATION_REQUIRED`, not as successful delivery.


## Multi-brand activation (2026-12-23)

1. Configure a provider in `.env`. Gemini keys are created in [Google AI Studio](https://ai.google.dev/gemini-api/docs/get-started); Groq keys in [Groq Console](https://console.groq.com/keys); Ollama is local and uses the [OpenAI-compatible API](https://docs.ollama.com/openai); Qwen keys are obtained in [Alibaba Model Studio](https://help.aliyun.com/en/model-studio/get-api-key). OpenAI uses its existing platform account. Provider access or billing terms are controlled by those services.
2. Default order is Gemini, Groq, Ollama, then OpenAI. Qwen is disabled unless `QWEN_ENABLED=true` and explicitly included in `AI_PROVIDER_ORDER`. `AI_PROVIDER_FALLBACK_ENABLED=false` prevents provider switching after failure; model/provider provenance is saved with generated content.
3. Apply `20261223120000_social_brand_profiles` only in a separate homologation database after backup and authorization. It was not applied to the persistent local SQLite database.
4. Run `npm run social:seed-brands` only against the reviewed target database. Upserts preserve existing profiles and create the initial brands/products without claims, photos, or prices.
5. Connect an OAuth account for each workspace and verify scopes/destination. Connected does not mean authorized to publish.
6. Start Redis, then enable both `SOCIAL_POSTING_ENGINE_ENABLED=true` and `SOCIAL_POSTING_SCHEDULER_ENABLED=true`. Brand schedules remain disabled until `publicationSettings.enabled=true`. Generated jobs remain drafts and require human approval.
7. Do not send commercial campaigns until each network is homologated and publication is explicitly authorized. PROCESSING/UNKNOWN_DELIVERY requires reconciliation; do not blindly resend.

Pending: local Redis, applying the migration in homologation, OAuth credentials/permissions per account, and a confirmed real publication per network.
