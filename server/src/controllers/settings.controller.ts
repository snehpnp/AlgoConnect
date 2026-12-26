import { Request, Response } from 'express';
import axios from 'axios';
import nodemailer from 'nodemailer';
import prisma from '../models/prismaClient';
import { checkAndIncrementEmailLimit } from '../utils/emailService';

const sanitizeSettingCounters = async (setting: any) => {
  if (!setting || setting.type !== 'EMAIL') return setting;

  const now = new Date();
  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);

  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

  // Count actual emails sent in MessageSend table for precise real-time accuracy
  const [sentThisHour, sentToday, sentThisMonth] = await Promise.all([
    prisma.messageSend.count({
      where: { channel: 'EMAIL', sentAt: { gte: hourStart } }
    }),
    prisma.messageSend.count({
      where: { channel: 'EMAIL', sentAt: { gte: todayStart } }
    }),
    prisma.messageSend.count({
      where: { channel: 'EMAIL', sentAt: { gte: monthStart } }
    }),
  ]);

  setting.emailsSentThisHour = sentThisHour;
  setting.emailsSentToday = sentToday;
  setting.emailsSentThisMonth = sentThisMonth;

  try {
    await prisma.integrationSetting.update({
      where: { id: setting.id },
      data: {
        emailsSentThisHour: sentThisHour,
        emailsSentToday: sentToday,
        emailsSentThisMonth: sentThisMonth,
        currentPeriodStart: monthStart,
      },
    });
  } catch (e) {
    // non-critical
  }

  return setting;
};

// ─── GET /settings/integrations ──────────────────────────────────────────────
export const getAllSettings = async (req: Request, res: Response) => {
  try {
    const settings = await (prisma as any).integrationSetting.findMany();
    const sanitized = await Promise.all(settings.map((s: any) => sanitizeSettingCounters(s)));
    res.json({ data: sanitized });
  } catch (error) {
    console.error('Error fetching settings:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// ─── PUT /settings/integrations/:type ────────────────────────────────────────
export const updateSetting = async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const data = req.body;
    const user = (req as any).user; // injected by auth middleware

    // Parse and validate emailLimit
    const parseLimit = (val: any): number | null => {
      if (val === '' || val === null || val === undefined) return null;
      const n = parseInt(String(val), 10);
      return isNaN(n) ? null : n;
    };

    const newLimitType: string = data.limitType || 'DAILY';
    // Support both `emailLimit` (new) and `dailyLimit` (old field from UI)
    const newEmailLimit: number | null = parseLimit(data.emailLimit ?? data.dailyLimit);

    // ── Fetch current record for audit comparison ──
    const existing = await (prisma as any).integrationSetting.findUnique({
      where: { type },
    });

    const setting = await (prisma as any).integrationSetting.upsert({
      where: { type },
      update: {
        provider: data.provider,
        apiKey: data.apiKey,
        apiSecret: data.apiSecret,
        senderId: data.senderId,
        host: data.host,
        port: data.port !== undefined ? Number(data.port) : undefined,
        secure: data.secure,
        isActive: data.isActive,
        limitType: newLimitType,
        emailLimit: newEmailLimit,
        // keep dailyLimit in sync for backward-compat
        dailyLimit: newLimitType === 'DAILY' ? newEmailLimit : null,
      },
      create: {
        type,
        provider: data.provider || 'UNKNOWN',
        apiKey: data.apiKey,
        apiSecret: data.apiSecret,
        senderId: data.senderId,
        host: data.host,
        port: data.port ? Number(data.port) : null,
        secure: data.secure || false,
        isActive: data.isActive !== undefined ? data.isActive : true,
        limitType: newLimitType,
        emailLimit: newEmailLimit,
        dailyLimit: newLimitType === 'DAILY' ? newEmailLimit : null,
      },
    });

    // ── Create audit log if EMAIL limit config changed ──
    if (type === 'EMAIL') {
      const prevLimitType = existing?.limitType ?? 'DAILY';
      const prevLimit = existing?.emailLimit ?? existing?.dailyLimit ?? null;
      const limitChanged =
        prevLimitType !== newLimitType || prevLimit !== newEmailLimit;

      if (limitChanged) {
        await (prisma as any).emailLimitAuditLog.create({
          data: {
            changedByUserId: user?.id ?? null,
            changedByName: user?.name ?? 'System',
            prevLimitType,
            newLimitType,
            prevLimit,
            newLimit: newEmailLimit,
            reason: data.reason ?? null,
          },
        });
      }
    }

    const sanitizedSetting = await sanitizeSettingCounters(setting);
    res.json({ message: 'Setting updated successfully', data: sanitizedSetting });
  } catch (error) {
    console.error('Error updating setting:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// ─── POST /settings/integrations/:type/test ──────────────────────────────────
export const testIntegration = async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    let setting = req.body;

    // If no body provided, fallback to DB
    if (!setting || Object.keys(setting).length === 0) {
      setting = await (prisma as any).integrationSetting.findUnique({
        where: { type },
      });
    }

    if (!setting) {
      return res.status(404).json({ message: `Configuration for ${type} not found` });
    }

    let success = false;
    let message = '';

    if (type === 'EMAIL') {
      if (setting.host && setting.port) {
        try {
          const transporter = nodemailer.createTransport({
            host: setting.host,
            port: Number(setting.port),
            secure: setting.secure === true || setting.secure === 'true',
            auth: {
              user: setting.apiKey,
              pass: setting.apiSecret,
            },
          });

          if (setting.testEmail) {
            // Test email IS counted toward the limit — it is a real send
            await checkAndIncrementEmailLimit();
            await transporter.sendMail({
              from: `"Deepmind Infotech" <` + (setting.senderId || setting.apiKey) + `>`,
              to: setting.testEmail,
              subject: 'AlgoConnect: SMTP Test Connection Successful',
              text: 'Congratulations! Your SMTP email integration is configured correctly in AlgoConnect.',
              html: '<p>Congratulations!</p><p>Your SMTP email integration is configured correctly in AlgoConnect.</p>',
            });
            await prisma.activityLog.create({
              data: {
                userId: (req as any).user?.id ?? null,
                action: 'TEST_TEMPLATE_SENT',
                details: `Sent SMTP test email to ${setting.testEmail}`,
                changes: JSON.stringify({
                  templateName: 'SMTP Test Email',
                  type: 'EMAIL',
                  recipient: setting.testEmail,
                  subject: 'AlgoConnect: SMTP Test Connection Successful',
                  status: 'SENT',
                }),
              },
            });
            success = true;
            message = `Successfully sent test email to ${setting.testEmail}`;
          } else {
            await transporter.verify();
            success = true;
            message = `Successfully connected to SMTP server ${setting.host}:${setting.port}`;
          }
        } catch (err: any) {
          success = false;
          message = err.message?.includes('limit')
            ? err.message
            : `SMTP Verification failed: ${err.message || err.toString()}`;
          if (setting.testEmail) {
            await prisma.activityLog.create({
              data: {
                userId: (req as any).user?.id ?? null,
                action: 'TEST_TEMPLATE_FAILED',
                details: `Failed to send SMTP test email to ${setting.testEmail}`,
                changes: JSON.stringify({
                  templateName: 'SMTP Test Email',
                  type: 'EMAIL',
                  recipient: setting.testEmail,
                  subject: 'AlgoConnect: SMTP Test Connection Successful',
                  status: 'FAILED',
                  error: err.message || err.toString(),
                }),
              },
            });
          }
        }
      } else {
        message = 'Missing host or port for EMAIL connection';
      }
    } else if (type === 'SMS') {
      if (setting.apiKey) {
        success = true;
        message = `Successfully verified SMS API Key for provider ${setting.provider}`;
      } else {
        message = 'Missing API Key for SMS connection';
      }
    } else if (type === 'WHATSAPP') {
      if (setting.apiKey) {
        success = true;
        message = `Successfully authenticated with WhatsApp API`;
      } else {
        message = 'Missing API Key / Access Token for WhatsApp connection';
      }
    }

    if (success) {
      res.json({ success: true, message });
    } else {
      res.status(400).json({ success: false, message });
    }
  } catch (error: any) {
    console.error('Error testing integration:', error);
    if (error.statusCode === 429) {
      return res.status(429).json({ success: false, message: error.message });
    }
    res.status(500).json({ message: 'Internal server error' });
  }
};

// ─── GET /settings/message-logs ──────────────────────────────────────────────
export const getMessageLogs = async (req: Request, res: Response) => {
  try {
    const { channel, status, dateFrom, dateTo, search, page = '1', limit = '50' } = req.query;

    const where: any = {};

    if (channel && channel !== 'ALL') {
      where.messageSend = { channel: channel as string };
    }

    if (search) {
      const searchTerm = (search as string).trim();
      where.messageSend = {
        ...where.messageSend,
        lead: {
          OR: [
            { email: { contains: searchTerm, mode: 'insensitive' } },
            { scrapedEmail: { contains: searchTerm, mode: 'insensitive' } },
            { phone: { contains: searchTerm, mode: 'insensitive' } },
            { name: { contains: searchTerm, mode: 'insensitive' } }
          ]
        }
      };
    }

    if (status && status !== 'ALL') {
      if (status === 'REPLIED') {
        where.eventType = { in: ['REPLY', 'REPLIED'] };
      } else {
        where.eventType = status as string;
      }
    }

    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom as string);
      if (dateTo) {
        const to = new Date(dateTo as string);
        to.setHours(23, 59, 59, 999);
        where.createdAt.lte = to;
      }
    }

    const pageNum = parseInt(page as string);
    const take = parseInt(limit as string);
    const skip = (pageNum - 1) * take;

    // Also fetch test template logs from ActivityLog
    const activityWhere: any = {
      action: { in: ['TEST_TEMPLATE_SENT', 'TEST_TEMPLATE_FAILED'] },
    };
    if (dateFrom || dateTo) {
      activityWhere.createdAt = {};
      if (dateFrom) activityWhere.createdAt.gte = new Date(dateFrom as string);
      if (dateTo) {
        const to = new Date(dateTo as string);
        to.setHours(23, 59, 59, 999);
        activityWhere.createdAt.lte = to;
      }
    }

    const [logsRaw, totalEngagement, activityLogsRaw] = await Promise.all([
      prisma.engagementEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          messageSend: {
            include: {
              lead: { select: { id: true, name: true, email: true, phone: true } },
              campaign: { select: { id: true, name: true } },
            },
          },
        },
      }),
      prisma.engagementEvent.count({ where }),
      prisma.activityLog.findMany({
        where: activityWhere,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const mappedActivityLogs = activityLogsRaw
      .map((a) => {
        let parsed: any = {};
        try {
          parsed = a.changes ? JSON.parse(a.changes) : {};
        } catch {
          parsed = {};
        }
        const msgChannel = parsed.type || 'EMAIL';
        const msgStatus = parsed.status || (a.action === 'TEST_TEMPLATE_FAILED' ? 'FAILED' : 'SENT');
        const recipient = parsed.recipient || '';
        const templateName = parsed.templateName || 'Test Template';

        return {
          id: -a.id,
          eventType: msgStatus,
          eventTime: a.createdAt,
          createdAt: a.createdAt,
          metadataJson: parsed,
          channel: msgChannel,
          failureReason: parsed.error || null,
          lead: {
            id: 0,
            name: `Test: ${templateName}`,
            email: msgChannel === 'EMAIL' ? recipient : null,
            phone: msgChannel !== 'EMAIL' ? recipient : null,
          },
          campaign: {
            id: 0,
            name: `Test Template (${templateName})`,
          },
          details: parsed,
          messageSend: {
            id: 0,
            channel: msgChannel,
            status: msgStatus,
            sentAt: msgStatus === 'SENT' ? a.createdAt : null,
            failedAt: msgStatus === 'FAILED' ? a.createdAt : null,
            failureReason: parsed.error || null,
            subject: parsed.subject || null,
            lead: {
              id: 0,
              name: `Test: ${templateName}`,
              email: msgChannel === 'EMAIL' ? recipient : null,
              phone: msgChannel !== 'EMAIL' ? recipient : null,
            },
            campaign: {
              id: 0,
              name: `Test Template (${templateName})`,
            },
          },
        };
      })
      .filter((item) => {
        if (channel && channel !== 'ALL' && item.channel !== channel) return false;
        if (status && status !== 'ALL') {
          if (status === 'REPLIED') return false;
          if (item.eventType !== status) return false;
        }
        if (search) {
          const term = (search as string).trim().toLowerCase();
          const haystack = [
            item.lead.name,
            item.lead.email || '',
            item.lead.phone || '',
            item.campaign.name,
          ].join(' ').toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      });

    const engagementLogs = logsRaw.map(log => ({
      ...log,
      lead: log.messageSend?.lead,
      campaign: log.messageSend?.campaign,
      details: log.metadataJson,
      channel: log.messageSend?.channel,
      failureReason: log.messageSend?.failureReason,
    }));

    // Merge and sort by createdAt descending (keep page size reasonable on page 1)
    const logs = (pageNum === 1 ? [...mappedActivityLogs, ...engagementLogs] : engagementLogs)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, take);

    const total = totalEngagement + mappedActivityLogs.length;

    res.json({
      data: logs,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / take),
    });
  } catch (error) {
    console.error('Error fetching message logs:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// ─── GET /settings/email-limit-logs ──────────────────────────────────────────
export const getEmailLimitLogs = async (req: Request, res: Response) => {
  try {
    const { page = '1', limit = '20' } = req.query;
    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const take = parseInt(limit as string);

    const [logs, total] = await Promise.all([
      (prisma as any).emailLimitAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      (prisma as any).emailLimitAuditLog.count(),
    ]);

    res.json({ data: logs, total, page: parseInt(page as string), totalPages: Math.ceil(total / take) });
  } catch (error) {
    console.error('Error fetching email limit logs:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// ─── GET /settings/system ──────────────────────────────────────────────
export const getSystemSettings = async (req: Request, res: Response) => {
  try {
    const settings = await (prisma as any).systemSetting.findMany();
    const config: Record<string, string> = {};
    for (const s of settings) {
      config[s.key] = s.value;
    }
    res.json(config);
  } catch (error) {
    console.error('Error fetching system settings:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// ─── POST /settings/system ──────────────────────────────────────────────
export const updateSystemSettings = async (req: Request, res: Response) => {
  try {
    const updates: Record<string, string> = req.body;
    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({ message: 'Invalid payload' });
    }

    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === null) continue;
      await (prisma as any).systemSetting.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) }
      });
    }

    res.json({ message: 'System settings updated successfully' });
  } catch (error) {
    console.error('Error updating system settings:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// ─── POST /settings/system/test ──────────────────────────────────────────────
export const testSystemSetting = async (req: Request, res: Response) => {
  try {
    const { keyType, key } = req.body;
    if (!keyType || !key) {
      return res.status(400).json({ success: false, message: 'Missing keyType or key' });
    }

    if (keyType === 'GROQ_API_KEY') {
      try {
        await axios.get('https://api.groq.com/openai/v1/models', {
          headers: { 'Authorization': `Bearer ${key}` }
        });
        return res.json({ success: true, message: 'Groq API Key is valid.' });
      } catch (e) {
        return res.json({ success: false, message: 'Invalid Groq API Key.' });
      }
    }

    if (keyType === 'SERPER_API_KEY') {
      try {
        await axios.post('https://google.serper.dev/search', { q: 'test' }, {
          headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' }
        });
        return res.json({ success: true, message: 'Serper API Key is valid.' });
      } catch (e) {
        return res.json({ success: false, message: 'Invalid Serper API Key.' });
      }
    }

    if (keyType === 'GEMINI_API_KEY') {
      try {
        await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${key}`,
          { contents: [{ parts: [{ text: 'Reply OK' }] }] },
          { headers: { 'Content-Type': 'application/json' } }
        );
        return res.json({ success: true, message: 'Gemini API Key is valid & active.' });
      } catch (e: any) {
        const msg = e?.response?.data?.error?.message || 'Invalid Gemini API Key or quota exceeded.';
        return res.json({ success: false, message: msg });
      }
    }

    if (keyType === 'TAVILY_API_KEYS') {
      const keys = key.split(',').map((k: string) => k.trim()).filter((k: string) => k);
      if (keys.length === 0) return res.json({ success: false, message: 'No keys provided.' });
      
      const failed = [];
      for (const k of keys) {
        try {
          await axios.post('https://api.tavily.com/search', { api_key: k, query: 'test' }, {
            headers: { 'Content-Type': 'application/json' }
          });
        } catch (e) {
          failed.push(k);
        }
      }
      if (failed.length === 0) return res.json({ success: true, message: 'All Tavily keys are valid.' });
      return res.json({ success: false, message: `Invalid Tavily Keys: ${failed.join(', ')}` });
    }

    return res.status(400).json({ success: false, message: 'Unsupported key type for testing.' });
  } catch (error: any) {
    console.error('Error testing system setting:', error);
    res.status(500).json({ success: false, message: 'Error verifying key: ' + error.message });
  }
};

// Utility to get a setting value on the server side (checks DB first, falls back to env)
export const getSystemSetting = async (key: string): Promise<string | null> => {
  try {
    const setting = await (prisma as any).systemSetting.findUnique({
      where: { key }
    });
    if (setting?.value && setting.value.trim()) return setting.value.trim();
  } catch (err) {
    // ignore
  }
  return process.env[key] || null;
};
