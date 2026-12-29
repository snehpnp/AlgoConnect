import { Router } from 'express';
import { authenticate, authorizeRoles } from '../middlewares/auth.middleware';
import {
  getCrawlerState,
  startCrawler,
  pauseCrawler,
  resumeCrawler,
  stopCrawler,
  resetCrawler,
  addCrawlerKeywords,
  deleteCrawlerKeyword,
  exportCrawlerCsv,
  exportCrawlerExcel,
  importCrawledLeadsToCrm,
  getHistoryCrawledLeads,
  exportHistoryCrawledCsv,
  getCrawlerApiKeys,
  updateCrawlerApiKeys,
} from '../controllers/leadCrawler.controller';

const router = Router();
const allowedRoles = ['System Admin', 'Growth Operator', 'Compliance Admin'];

router.get('/state', authenticate, authorizeRoles(...allowedRoles), getCrawlerState);
router.post('/start', authenticate, authorizeRoles(...allowedRoles), startCrawler);
router.post('/pause', authenticate, authorizeRoles(...allowedRoles), pauseCrawler);
router.post('/resume', authenticate, authorizeRoles(...allowedRoles), resumeCrawler);
router.post('/stop', authenticate, authorizeRoles(...allowedRoles), stopCrawler);
router.post('/reset', authenticate, authorizeRoles(...allowedRoles), resetCrawler);
router.post('/keywords', authenticate, authorizeRoles(...allowedRoles), addCrawlerKeywords);
router.delete('/keywords/:id', authenticate, authorizeRoles(...allowedRoles), deleteCrawlerKeyword);
router.get('/export/csv', authenticate, authorizeRoles(...allowedRoles), exportCrawlerCsv);
router.get('/export/excel', authenticate, authorizeRoles(...allowedRoles), exportCrawlerExcel);
router.get('/history', authenticate, authorizeRoles(...allowedRoles), getHistoryCrawledLeads);
router.get('/history/export/csv', authenticate, authorizeRoles(...allowedRoles), exportHistoryCrawledCsv);
router.get('/api-keys', authenticate, authorizeRoles(...allowedRoles), getCrawlerApiKeys);
router.put('/api-keys', authenticate, authorizeRoles(...allowedRoles), updateCrawlerApiKeys);
router.post('/import-to-leads', authenticate, authorizeRoles(...allowedRoles), importCrawledLeadsToCrm);

export default router;
