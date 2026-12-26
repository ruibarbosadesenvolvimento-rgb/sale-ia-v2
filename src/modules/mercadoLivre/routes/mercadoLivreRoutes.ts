// src/modules/mercadoLivre/routes/mercadoLivreRoutes.ts
import { Router } from 'express';
import * as authController from '../controllers/authController';
import { getAccount } from '../controllers/accountController';
import * as listingController from '../controllers/listingController';
import * as shipmentController from '../controllers/shipmentController';
import { handleWebhook } from '../notifications/webhookController';
import { recoverMissedFeeds } from '../controllers/missedFeedsRecoveryController';
import { healthCheck } from '../controllers/healthController';
import { syncItems } from '../controllers/syncController';
import { listItems } from '../controllers/itemsController';
import { syncOrders, listOrders } from '../controllers/orderSyncController';
import { getMetrics } from '../controllers/metricsController';
import {
  calculateDropshippingMargin,
  evaluateDropshippingProduct,
  evaluateDropshippingSupplier,
  getDropshippingRules,
  assessDropshippingSupplierCandidate,
  assessDropshippingProductCandidate,
  searchDropshippingMarketplace,
  listDropshippingResearchRuns,
  listDropshippingSnapshots,
  listDropshippingSupplierCandidates,
  validateDropshippingSupplierCandidate,
  listDropshippingAlerts,
  resolveDropshippingAlert,
  getDropshippingPriceHistory,
  listDropshippingProductCandidates,
  importLatestDropshippingResearchAsCandidates,
  updateDropshippingProductEconomics,
  getDropshippingDashboardSummary,
  evaluateDropshippingProductLifecycle,
  upsertDropshippingResearchWatch,
  listDropshippingResearchWatches,
  updateDropshippingResearchWatch,
  listDropshippingSupplierValidationHistory,
  getDropshippingResearchSchedulerStatus,
  bootstrapDropshippingResearchWatches,
  getDropshippingProviderReadiness,
  createDropshippingSupplierOffer,
  listDropshippingSupplierOffers,
} from '../controllers/dropshippingController';
import { collectDropshippingTrends, getDropshippingTrendChanges, getDropshippingTrendsHistory } from '../controllers/dropshippingTrendsController';
import { mercadoLivreAdminGuard } from '../middleware/adminGuard';
import { shopeeSellerController } from '../controllers/shopeeSellerController';
import { rateLimit } from '../../../middlewares/security';

const router = Router();

// --- SAÚDE ---
router.get('/health', healthCheck);

// --- AUTENTICAÇÃO ---
router.get('/auth/connect', authController.connect);
router.get('/auth/callback', authController.callback);
router.post('/auth/disconnect/:accountId', mercadoLivreAdminGuard, authController.disconnect);

// O webhook é público por definição: a validação do evento ocorre no controller.
router.post('/webhooks', rateLimit({ name: 'mercado-livre-webhook', windowMs: 60_000, limit: 1000 }), handleWebhook);

// Callback OAuth da Shopee: protegido por state de uso único e TTL curto; precisa ser acessível pelo redirecionamento externo.
router.get('/dropshipping/shopee-seller/oauth/callback', rateLimit({ name: 'shopee-seller-oauth-callback', windowMs: 60_000, limit: 30 }), shopeeSellerController.callback);

// Tudo abaixo do OAuth/webhook exige autorização administrativa do SALE-IA.
// O accountId continua sendo resolvido no backend; o cliente nunca é considerado
// uma fonte de autorização por si só.
router.use(mercadoLivreAdminGuard);

// Recuperação manual dos eventos que o Mercado Livre marcou como perdidos.
// Esta operação consulta apenas a conta autorizada e enfileira eventos suportados.
router.post('/webhooks/recover', rateLimit({ name: 'mercado-livre-missed-feeds-recovery', windowMs: 60_000, limit: 10 }), recoverMissedFeeds);

// --- INTELIGÊNCIA DE DROPSHIPPING ---
// Estes endpoints calculam scores; não publicam anúncios nem criam pedidos.
router.get('/dropshipping/rules', getDropshippingRules);
router.get('/dropshipping/providers/status', getDropshippingProviderReadiness);
router.get('/dropshipping/shopee-seller/status', shopeeSellerController.status);
router.post('/dropshipping/shopee-seller/oauth/start', rateLimit({ name: 'shopee-seller-oauth-start', windowMs: 60_000, limit: 10 }), shopeeSellerController.start);
router.get('/dropshipping/shopee-seller/shop', shopeeSellerController.shop);
router.post('/dropshipping/shopee-seller/items', shopeeSellerController.items);
router.get('/dropshipping/dashboard/summary', getDropshippingDashboardSummary);
router.get('/dropshipping/research/marketplace', rateLimit({ name: 'dropshipping-marketplace-research', windowMs: 60_000, limit: 10 }), searchDropshippingMarketplace);
router.post('/dropshipping/trends/collect', rateLimit({ name: 'dropshipping-trends-collect', windowMs: 60_000, limit: 5 }), collectDropshippingTrends);
router.get('/dropshipping/trends/history', getDropshippingTrendsHistory);
router.get('/dropshipping/trends/changes', getDropshippingTrendChanges);
router.get('/dropshipping/research/runs', listDropshippingResearchRuns);
router.get('/dropshipping/research/watches', listDropshippingResearchWatches);
router.get('/dropshipping/research/scheduler-status', getDropshippingResearchSchedulerStatus);
router.post('/dropshipping/research/watches/bootstrap', bootstrapDropshippingResearchWatches);
router.post('/dropshipping/research/watches', upsertDropshippingResearchWatch);
router.patch('/dropshipping/research/watches/:id', updateDropshippingResearchWatch);
router.get('/dropshipping/research/snapshots', listDropshippingSnapshots);
router.get('/dropshipping/research/price-history/:itemId', getDropshippingPriceHistory);
router.get('/dropshipping/suppliers/candidates', listDropshippingSupplierCandidates);
router.get('/dropshipping/suppliers/candidates/:id/validations', listDropshippingSupplierValidationHistory);
router.post('/dropshipping/suppliers/candidates/:id/validate', validateDropshippingSupplierCandidate);
router.get('/dropshipping/alerts', listDropshippingAlerts);
router.post('/dropshipping/alerts/:id/resolve', resolveDropshippingAlert);
router.post('/dropshipping/assess-supplier-candidate', assessDropshippingSupplierCandidate);
router.post('/dropshipping/assess-product-candidate', assessDropshippingProductCandidate);
router.get('/dropshipping/products/candidates', listDropshippingProductCandidates);
router.post('/dropshipping/products/candidates/:id/evaluate', evaluateDropshippingProductLifecycle);
router.get('/dropshipping/products/candidates/:id/supplier-offers', listDropshippingSupplierOffers);
router.post('/dropshipping/products/candidates/:id/supplier-offers', createDropshippingSupplierOffer);
router.post('/dropshipping/research/import-latest', importLatestDropshippingResearchAsCandidates);
router.patch('/dropshipping/products/candidates/:id/economics', updateDropshippingProductEconomics);
router.post('/dropshipping/calculate-margin', calculateDropshippingMargin);
router.post('/dropshipping/score-supplier', evaluateDropshippingSupplier);
router.post('/dropshipping/score-product', evaluateDropshippingProduct);

// --- CONTA ---
router.get('/account', getAccount);

// --- SINCRONIZAÇÃO DE ANÚNCIOS ---
router.post('/sync/items', syncItems);

// --- ANÚNCIOS (ITEMS) ---
router.get('/items', listItems);

// --- SINCRONIZAÇÃO DE PEDIDOS ---
router.post('/sync/orders', syncOrders);
router.post('/sync/shipments', shipmentController.syncShipments);

// --- MÉTRICAS ---
router.get('/metrics', getMetrics);

// --- PEDIDOS (ORDERS) ---
router.get('/orders', listOrders);

// --- LISTAGENS (API DIRETA DO ML) ---
router.get('/listings', listingController.getListings);
router.get('/listings/:id', listingController.getItem);
router.post('/listings', listingController.createListing);
router.patch('/listings/:id', listingController.updateListing);
router.post('/listings/:id/pause', listingController.pauseListing);
router.post('/listings/:id/activate', listingController.activateListing);

// --- ENVIO (SHIPMENTS) ---
router.get('/shipments', shipmentController.listShipments);
router.get('/shipments/:id', shipmentController.getShipment);
router.get('/shipments/:id/label', shipmentController.getShipmentLabel);

export default router;
