import { PrismaClient } from '@prisma/client';
import { initialSocialBrands } from '../src/modules/social-media-factory/initial-brands';

const prisma = new PrismaClient();

async function main() {
  for (const configuration of initialSocialBrands) {
    const workspace = await prisma.socialWorkspace.upsert({
      where: { slug: configuration.workspace.slug },
      create: configuration.workspace,
      update: {},
    });
    await prisma.socialBrand.upsert({
      where: { workspaceId_slug: { workspaceId: workspace.id, slug: configuration.brand.slug } },
      create: {
        workspaceId: workspace.id,
        name: configuration.brand.name,
        slug: configuration.brand.slug,
        facts: JSON.stringify(configuration.brand.facts),
        verifiedClaims: JSON.stringify(configuration.brand.verifiedClaims),
      },
      update: {},
    });
  }
  console.log('Initial social brand configuration ensured; no products or claims were added.');
}

main().finally(() => prisma.$disconnect());
