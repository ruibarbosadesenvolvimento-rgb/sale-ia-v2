export const initialSocialBrands = [
  {
    workspace: { name: 'Práticos Produtos de Limpeza', slug: 'praticos-produtos-de-limpeza', niche: 'Produtos de limpeza' },
    brand: {
      name: 'Práticos Produtos de Limpeza',
      slug: 'praticos-produtos-de-limpeza',
      facts: [] as Array<{ text: string; source: string }>,
      verifiedClaims: [] as Array<{ text: string; source: string; verifiedAt?: string }>,
      products: [] as string[],
    },
  },
] as const;
