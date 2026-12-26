import { SocialPublisherService } from '../src/modules/factory-ebook/services/social-publisher.service';

describe('Factory Ebook social calendar', () => {
  it('creates 30 planned posts without claiming the book is already published', () => {
    const posts = new SocialPublisherService().gerarCalendario30Dias({
      titulo: 'Meu Livro de Colorir', tema: 'Animais',
    });

    expect(posts).toHaveLength(30);
    expect(posts.every(post => !/já está disponível|link na bio/i.test(post.legenda))).toBe(true);
    expect(posts.some(post => /depois da publicação/i.test(post.legenda))).toBe(true);
  });

  it('does not invent customer testimonials', () => {
    const posts = new SocialPublisherService().gerarCalendario30Dias({
      titulo: 'Meu Livro', tema: 'Natureza',
    });
    const testimonial = posts.find(post => post.tema === 'Depoimento de cliente real');
    expect(testimonial?.hook).toContain('depoimento real e autorizado');
  });
});
