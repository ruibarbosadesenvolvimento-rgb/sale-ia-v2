type LivroMetadata = {
  titulo: string;
  subtitulo?: string;
  autor?: string;
  tema: string;
  paginas?: number;
  tamanho?: string;
  capa?: string;
  faixaEtaria?: string;
};

type KeywordMap = Record<string, string>;
type CategoryMap = Record<string, string[]>;

const cleanText = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

export class AmazonUploadAssistant {
  gerarMetadadosKDP(metadataLivro: LivroMetadata) {
    if (!metadataLivro || typeof metadataLivro !== 'object' || Array.isArray(metadataLivro)) {
      throw new Error('Metadados do livro inválidos');
    }

    const titulo = cleanText(metadataLivro.titulo, 200);
    const tema = cleanText(metadataLivro.tema, 120);
    const subtitulo = cleanText(metadataLivro.subtitulo, 200);
    const autor = cleanText(metadataLivro.autor, 120);
    const capa = cleanText(metadataLivro.capa, 40);

    if (!titulo) throw new Error('Título do livro inválido');
    if (!tema) throw new Error('Tema do livro inválido');

    const rawPages = typeof metadataLivro.paginas === 'number' || typeof metadataLivro.paginas === 'string'
      ? Number(metadataLivro.paginas)
      : 0;
    const paginas = Number.isInteger(rawPages) ? Math.max(1, Math.min(500, rawPages)) : 1;
    const tamanho = metadataLivro.tamanho === '6x9' || metadataLivro.tamanho === '8x10' || metadataLivro.tamanho === '8.5x11'
      ? metadataLivro.tamanho
      : '8.5x11';

    const normalizedMetadata: LivroMetadata = {
      titulo,
      subtitulo,
      autor,
      tema,
      paginas,
      tamanho,
      capa: capa || 'Capa comum'
    };

    return {
      titulo_completo: titulo + (subtitulo ? ': ' + subtitulo : ''),
      autor: autor || 'Autor independente',
      descricao_html: this.formatarDescricaoAmazon(normalizedMetadata),
      palavras_chave_7_slots: this.gerarKeywordsAmazon(tema),
      categorias: this.gerarCategoriasAmazon(tema),
      faixa_etaria: cleanText(metadataLivro.faixaEtaria, 80) || 'Nao informada',
      idioma: 'Português (Brasil)',
      dimensoes: tamanho === '6x9' ? '6 x 9 polegadas' : tamanho === '8x10' ? '8 x 10 polegadas' : '8.5 x 11 polegadas',
      tipo_capa: normalizedMetadata.capa,
      aviso_legal: 'Este é um livro de colorir. As imagens são destinadas a ser coloridas pelo usuário.'
    };
  }

  private formatarDescricaoAmazon(meta: LivroMetadata): string {
    const escapeHtml = (value: string) => value
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const tema = escapeHtml(cleanText(meta.tema, 120));
    const paginas = Math.max(1, Math.min(500, Number(meta.paginas) || 1));
    const tamanho = escapeHtml(cleanText(meta.tamanho, 20));
    const capa = escapeHtml(cleanText(meta.capa, 40) || 'Capa comum');

    return '<b>Livro de colorir sobre ' + tema + '.</b><br><br>' +
      'Paginas informadas: ' + paginas + '.<br>' +
      'Formato informado: ' + tamanho + ' polegadas.<br>' +
      'Tipo de capa informado: ' + capa + '.<br><br>' +
      'Revise o arquivo final, as detalhes do produto e os requisitos atuais da Amazon KDP antes do cadastro.';
  }
  private gerarKeywordsAmazon(tema: string): string[] {
    const normalized = cleanText(tema, 120).toLowerCase();
    const mapa: KeywordMap = {
      animais: 'livro colorir animais, desenho infantil, atividades kids, natureza, bichos',
      mandala: 'livro colorir adulto, anti estresse, relaxamento, mindfulness, meditação',
      default: 'livro para colorir, atividades criativas, presente infantil, arte, lazer'
    };
    const base = mapa[normalized] || mapa.default;
    return base.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 7);
  }

  private gerarCategoriasAmazon(tema: string): string[] {
    const normalized = cleanText(tema, 120).toLowerCase();
    const mapa: CategoryMap = {
      animais: ['Juvenile Nonfiction > Art > Drawing', 'Crafts, Hobbies & Home > Animal Coloring Books'],
      mandala: ['Crafts, Hobbies & Home > Flower Coloring Books', 'Self-Help > Meditation'],
      default: ['Crafts, Hobbies & Home > General Coloring Books', 'Juvenile Nonfiction > Art > Drawing']
    };
    return [...(mapa[normalized] || mapa.default)];
  }
}
