import { Request, Response } from 'express';
import { hunterService } from '../services/hunterService';
import { hunterProspectorService } from '../services/hunterProspectorService';

function ok(res:Response,data:any){ return res.json({success:true,data}); }
function fail(res:Response,e:any){ return res.status(500).json({success:false,error:e?.message||'HUNTER_ERROR'}); }

export const hunterController = {
  async businesses(req:Request,res:Response){
    try {
      return ok(res, await hunterProspectorService.listBusinesses({
        segment: req.query.segment, city: req.query.city, state: req.query.state,
        search: req.query.search, page: req.query.page, limit: req.query.limit,
      }));
    } catch (e) { return fail(res, e); }
  },
  async prospect(req:Request,res:Response){
    try {
      return ok(res, await hunterProspectorService.search(req.body || {}));
    } catch (e:any) {
      const code = e?.message || 'HUNTER_PROSPECTING_ERROR';
      const status = ['HUNTER_MODE_INVALID','HUNTER_LOCATION_REQUIRED','HUNTER_SEGMENT_REQUIRED','PROSPECTING_QUERY_REQUIRED','PROSPECTING_CITY_REQUIRED'].includes(code) ? 400
        : code.startsWith('PROSPECTING_NOT_CONFIGURED') ? 503
        : code.includes('RATE_LIMITED') ? 429
        : code.includes('QUOTA_EXHAUSTED') ? 503
        : code.includes('SEARCH_FAILED') || code.includes('GEOCODING_FAILED') ? 502
        : 500;
      return res.status(status).json({ success:false, error:code });
    }
  },
  async research(req:Request,res:Response){ try{return ok(res,await hunterService.researchMarket(req.body));}catch(e){return fail(res,e);} },
  async dashboard(req:Request,res:Response){ try{return ok(res,await hunterService.dashboard());}catch(e){return fail(res,e);} },
  async opportunities(req:Request,res:Response){ try{return ok(res,await hunterService.listOpportunities());}catch(e){return fail(res,e);} },
  async createOpportunity(req:Request,res:Response){ try{return ok(res,await hunterService.createOpportunity(req.body));}catch(e){return fail(res,e);} },
  async evidence(req:Request,res:Response){ try{return ok(res,await hunterService.addEvidence(req.params.id,req.body));}catch(e){return fail(res,e);} },
  async suppliers(req:Request,res:Response){ try{return ok(res,await hunterService.suppliers());}catch(e){return fail(res,e);} },
  async createSupplier(req:Request,res:Response){ try{return ok(res,await hunterService.createSupplier(req.body));}catch(e){return fail(res,e);} },
  async products(req:Request,res:Response){ try{return ok(res,await hunterService.products());}catch(e){return fail(res,e);} },
  async createProduct(req:Request,res:Response){ try{return ok(res,await hunterService.createProduct(req.body));}catch(e){return fail(res,e);} },
  async supplierChecklist(req:Request,res:Response){ try{return ok(res,await hunterService.supplierChecklist(req.params.id));}catch(e){return fail(res,e);} },
  async platforms(req:Request,res:Response){ try{return ok(res,await hunterService.platformBootstrap());}catch(e){return fail(res,e);} }
};
