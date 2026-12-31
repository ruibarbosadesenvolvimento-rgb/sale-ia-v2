import 'dotenv/config';
import { dashboardRoutes } from './modules/dashboard/dashboard.routes';
import { websiteDemoFactoryService } from './services/prospecting/websiteDemoFactoryService';
import { mercadoLivreWebhookWorker } from './modules/mercadoLivre/workers/mercadoLivreWebhookWorker';
import { startDropshippingResearchScheduler } from './modules/mercadoLivre/services/dropshippingResearchScheduler';
import app from './app';
import { startBlogFactoryScheduler } from './modules/blogFactory/blogFactory.scheduler';
import { startSocialMediaFactoryScheduler, shouldStartLegacySocialMediaFactoryScheduler } from './modules/social-media-factory/social-media-factory.scheduler';
import { startRbFactoryMaintenanceJob } from './jobs/rbFactoryMaintenanceJob';

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

let server;

// Rotas do dashboard
app.use('/dashboard', dashboardRoutes);

if (process.env.NODE_ENV !== 'test') {
  server = app.listen(Number(PORT), HOST, async () => {
    console.log(`[SERVER] Rodando na porta ${PORT}`);
    startRbFactoryMaintenanceJob();
    mercadoLivreWebhookWorker.start();
    if (String(process.env.SOCIAL_MEDIA_FACTORY_ENABLED || '').toLowerCase() === 'true') {
      if (shouldStartLegacySocialMediaFactoryScheduler()) {
        startSocialMediaFactoryScheduler();
        console.log('[SOCIAL MEDIA FACTORY] Agendador legado ativado.');
      } else {
        console.warn('[SOCIAL MEDIA FACTORY] Agendador legado ignorado porque o worker Social Posting independente está ativo; isso evita duplicar conteúdo agendado.');
      }
    }
    if (String(process.env.BLOG_FACTORY_AUTORUN_ENABLED || '').toLowerCase() === 'true') {
      startBlogFactoryScheduler();
      console.log('[BLOG FACTORY] Agendador ativado.');
    }
    if (String(process.env.DROPSHIPPING_AUTORESEARCH_ENABLED || '').toLowerCase() === 'true') {
      const configuredTick = Number(process.env.DROPSHIPPING_AUTORESEARCH_TICK_MS || 60000);
      startDropshippingResearchScheduler(Number.isFinite(configuredTick) ? configuredTick : 60000);
      console.log('[DROPSHIPPING] Pesquisa agendada ativada.');
    }
    if (String(process.env.RB_FACTORY_AUTONOMY_ENABLED || '').toLowerCase() === 'true') {
      try {
        const { rbFactorySalesAutonomyService } = await import('./services/rbFactorySalesAutonomyService');
        await rbFactorySalesAutonomyService.start();
        console.log('[RB FACTORY] Autonomia iniciada automaticamente.');
      } catch (error: any) {
        console.error('[RB FACTORY] Falha ao iniciar autonomia:', error?.message || error);
      }
    }
  });
}

export default server;
