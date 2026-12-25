import { PrismaClient } from '@prisma/client';
import { initialSocialBrands } from '../src/modules/social-media-factory/initial-brands';

const prisma = new PrismaClient();

async function main() {
  for (const configuration of initialSocialBrands) {
    const workspace = await prisma.socialWorkspace.upsert({
      where: { slug: configuration.workspace.slug },
      create: { ...configuration.workspace, timezone: 'America/Sao_Paulo' },
      update: {},
    });
    const brand = await prisma.socialBrand.upsert({
      where: { workspaceId_slug: { workspaceId: workspace.id, slug: configuration.brand.slug } },
      create: { workspaceId: workspace.id, name: configuration.brand.name, slug: configuration.brand.slug, facts: '[]', verifiedClaims: '[]' },
      update: {},
    });
    for (const name of configuration.brand.products) {
      const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      await prisma.socialProduct.upsert({
        where: { brandId_slug: { brandId: brand.id, slug } },
        create: { brandId: brand.id, name, slug, facts: '[]', verifiedClaims: '[]', imageUrls: '[]' },
        update: {},
      });
    }
  }
  console.log('Initial brand records ensured without changing existing profiles or inventing claims.');
}
main().finally(() => prisma.$disconnect());
