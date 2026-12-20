import { AmazonUploadAssistant } from '../src/modules/factory-ebook/services/amazon-upload.service';
import { AmazonExpertService } from '../src/modules/factory-ebook/services/amazon-expert.service';

describe('Factory Ebook KDP metadata factual safety', () => {
  const assistant = new AmazonUploadAssistant();

  it('uses supplied book attributes and does not invent age, drawing count, paper, or quality claims', () => {
    const result = assistant.gerarMetadadosKDP({
      titulo: 'Livro exemplo',
      tema: 'Animais',
      paginas: 32,
      tamanho: '6x9',
      capa: 'Capa comum',
    });

    expect(result.faixa_etaria).toBe('Nao informada');
    expect(result.descricao_html).toContain('Paginas informadas: 32');
    expect(result.descricao_html).toContain('Formato informado: 6x9 polegadas');
    expect(result.descricao_html).not.toMatch(/exclusivo|desenhos únicos|alta qualidade|papel adequado|relaxar e se divertir/i);
  });

  it('escapes user supplied topic text before embedding it in HTML', () => {
    const result = assistant.gerarMetadadosKDP({
      titulo: 'Livro exemplo',
      tema: '<script>alert(1)</script>',
      faixaEtaria: '12+ anos',
    });

    expect(result.faixa_etaria).toBe('12+ anos');
    expect(result.descricao_html).not.toContain('<script>');
    expect(result.descricao_html).toContain('&lt;script&gt;');
  });
});

describe('Factory Ebook market references', () => {
  const expert = new AmazonExpertService();

  it('labels static niche data as unverified and not live', async () => {
    const result = await expert.listarTendencias();
    expect(result.dadosAoVivo).toBe(false);
    expect(result.origem).toBe('REFERENCIA_LOCAL_NAO_VERIFICADA');
    expect(result.atualizadoEm).toBeNull();
    expect(result.aviso).toMatch(/nao sao dados atuais/i);
  });

  it('generates title drafts without inventing counts or sales evidence', async () => {
    const result = await expert.gerarTitulosVendaveis('animais', 'colorir');
    expect(result.dadosAoVivo).toBe(false);
    expect(result.revisaoHumanaNecessaria).toBe(true);
    expect(result.titulosSugeridos.join(' ')).not.toMatch(/\d|vendem|mais vendidos/i);
  });
});
