import { Router } from 'express';
import {
  getAllSettings,
  updateSetting,
  testIntegration,
  getMessageLogs,
  getEmailLimitLogs,
  getSystemSettings,
  updateSystemSettings,
  testSystemSetting
} from '../controllers/settings.controller';

const router = Router();

router.get('/integrations', getAllSettings);
router.put('/integrations/:type', updateSetting);
router.post('/integrations/:type/test', testIntegration);
router.get('/message-logs', getMessageLogs);
router.get('/email-limit-logs', getEmailLimitLogs);

router.get('/system', getSystemSettings);
router.post('/system', updateSystemSettings);
router.post('/system/test', testSystemSetting);

export default router;
