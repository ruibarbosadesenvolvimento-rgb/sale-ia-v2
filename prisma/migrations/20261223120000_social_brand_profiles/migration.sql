-- Additive social brand/product profile fields. Existing rows receive neutral defaults.
ALTER TABLE "SocialBrand" ADD COLUMN "description" TEXT;
ALTER TABLE "SocialBrand" ADD COLUMN "visualIdentity" TEXT NOT NULL DEFAULT '{}';
ALTER TABLE "SocialBrand" ADD COLUMN "targetAudience" TEXT;
ALTER TABLE "SocialBrand" ADD COLUMN "serviceRegion" TEXT;
ALTER TABLE "SocialBrand" ADD COLUMN "communicationTone" TEXT NOT NULL DEFAULT 'neutro';
ALTER TABLE "SocialBrand" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo';
ALTER TABLE "SocialBrand" ADD COLUMN "publicationSettings" TEXT NOT NULL DEFAULT '{"enabled":false,"postsPerDay":4,"times":["09:00","12:00","15:00","18:00"],"weekdays":[1,2,3,4,5,6,7]}';
ALTER TABLE "SocialBrand" ADD COLUMN "campaignHistory" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "SocialProduct" ADD COLUMN "imageUrls" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "SocialProduct" ADD COLUMN "price" REAL;
ALTER TABLE "SocialProduct" ADD COLUMN "audience" TEXT;
ALTER TABLE "SocialProduct" ADD COLUMN "campaignLabel" TEXT;
