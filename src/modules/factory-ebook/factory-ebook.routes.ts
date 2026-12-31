import { Router } from 'express';
import { adminAuthorization } from '../../middlewares/security';
import {
  statusFactoryEbook, calcularCapaKdp, analisarNichoAmazon, listarTendenciasAmazon, gerarLivroPDF, gerarLivroCompleto,
  gerarImagemComGemini, gerarLivroComImagensMuse, prepararUploadAmazon, gerarCalendarioSocial, listarLivrosGerados, baixarLivroPDF, importarCalendarioSocial
} from './factory-ebook.controller';

export const factoryEbookRoutes = Router();
factoryEbookRoutes.use(adminAuthorization);
factoryEbookRoutes.get('/status', statusFactoryEbook);
factoryEbookRoutes.post('/amazon/capa/calcular-dimensoes', calcularCapaKdp);
factoryEbookRoutes.get('/amazon/nicho/:nicho', analisarNichoAmazon);
factoryEbookRoutes.get('/amazon/tendencias', listarTendenciasAmazon);
factoryEbookRoutes.post('/livro/gerar', gerarLivroPDF);
factoryEbookRoutes.post('/livro/gerar-completo', gerarLivroCompleto);
factoryEbookRoutes.post('/livro/gerar-com-imagens-muse', gerarLivroComImagensMuse);
factoryEbookRoutes.post('/ia/gerar-imagem', gerarImagemComGemini);
factoryEbookRoutes.post('/amazon/preparar-upload', prepararUploadAmazon);
factoryEbookRoutes.post('/social/calendario', gerarCalendarioSocial);
factoryEbookRoutes.post('/social/importar-calendario', importarCalendarioSocial);
factoryEbookRoutes.get('/livro/listar', listarLivrosGerados);
factoryEbookRoutes.get('/livro/:fileName/download', baixarLivroPDF);
