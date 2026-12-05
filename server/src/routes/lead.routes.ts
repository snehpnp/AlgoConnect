import { Router } from 'express';
import { importLeads, getLeads, getLeadById, createLead, updateLead, deleteLead, getLeadLogs, sendDirectMessage, getLeadMessageHistory } from '../controllers/lead.controller';
import { checkSebiNewLeads, importSebiLeads } from '../controllers/sebi-sync.controller';
import { authenticate } from '../middlewares/auth.middleware';
import multer from 'multer';
import path from 'path';
import fs from 'fs';

const uploadDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, file.originalname)
});

const upload = multer({ storage });

const router = Router();

// All lead routes require a valid JWT token
router.get('/', authenticate, getLeads);
router.post('/sebi-check', authenticate, checkSebiNewLeads);
router.post('/sebi-import', authenticate, importSebiLeads);
router.post('/', authenticate, createLead);
router.get('/:id', authenticate, getLeadById);
router.put('/:id', authenticate, updateLead);
router.delete('/:id', authenticate, deleteLead);
router.post('/import', authenticate, importLeads);
router.post('/:id/send-message', authenticate, sendDirectMessage);
router.get('/:id/messages', authenticate, getLeadMessageHistory);

// Chunked File Upload endpoints
import { uploadChunk, processFile, getFilterOptions, rescrapeBouncedLeads, scrapeLeadContactInfo, getLeadManagementStats, checkExistingRegNos, bulkFindWebsites } from '../controllers/lead.controller';
router.post('/check-existing-reg', authenticate, checkExistingRegNos);
router.get('/filters/options', authenticate, getFilterOptions);
router.get('/management/stats', authenticate, getLeadManagementStats);
router.post('/rescrape-bounced', authenticate, rescrapeBouncedLeads);
router.post('/bulk-find-websites', authenticate, bulkFindWebsites);
router.post('/:id/scrape', authenticate, scrapeLeadContactInfo);
router.post('/upload-chunk', authenticate, upload.single('chunk'), uploadChunk);
router.post('/process-file', authenticate, processFile);

router.get('/:id/logs', authenticate, getLeadLogs);

export default router;
