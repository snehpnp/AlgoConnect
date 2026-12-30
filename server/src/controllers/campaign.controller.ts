import { Request, Response } from 'express';
import prisma from '../models/prismaClient';
import { asyncHandler } from '../utils/asyncHandler';
import { sendEmail, getEmailSenderId } from '../utils/emailService';
import { getSystemSetting } from './settings.controller';

export const getCampaigns = asyncHandler(async (req: Request, res: Response) => {
  const campaigns = await prisma.campaign.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      segments: { select: { id: true, name: true } },
      _count: {
        select: { leads: true }
      }
    }
  });
  res.status(200).json({ data: campaigns, message: 'Campaigns retrieved successfully' });
});

export const getCampaignById = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const campaign = await prisma.campaign.findUnique({
    where: { id: parseInt(id as string) },
    include: {
      segments: { select: { id: true, name: true, rules: true } },
      automations: true,
      leads: { select: { id: true, name: true, email: true, phone: true } },
      _count: { select: { leads: true } }
    }
  });

  if (!campaign) {
    throw new Error('Campaign not found');
  }
  
  const segmentLeads = await getLeadsForSegments(campaign.segments);
  const segmentLeadIds = new Set(segmentLeads.map(l => l.id));
  const manualLeads = campaign.leads.filter(l => !segmentLeadIds.has(l.id));
  
  const responseData = {
    ...campaign,
    manualLeads
  };

  res.status(200).json({ data: responseData, message: 'Campaign retrieved successfully' });
});

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isValidEmail = (email: string | null | undefined): boolean => {
  if (!email || typeof email !== 'string' || email.trim() === '') return false;
  return EMAIL_REGEX.test(email.trim());
};

export const getEmailPriorityRank = (email: string | null | undefined): number => {
  if (!isValidEmail(email)) return 3; // Rank 3: Invalid or Empty Email (Last)
  const trimmed = email!.trim().toLowerCase();
  if (trimmed.endsWith('@gmail.com')) return 1; // Rank 1: Valid @gmail.com (First)
  return 2; // Rank 2: Other valid email domains (@yahoo.com, custom domain, etc.)
};

// â”€â”€â”€ Segment Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const buildWhereClauseFromSegmentRules = (rules: any): any => {
  if (!rules || typeof rules !== 'object') return {};

  const whereClause: any = {};
  
  if (rules.openedOnly) {
    whereClause.messageSends = {
      some: { status: { in: ['OPENED', 'CLICKED', 'REPLIED'] } },
    };
  }
  if (rules.entityType && rules.entityType !== 'All') {
    if (Array.isArray(rules.entityType)) {
      if (rules.entityType.length > 0) whereClause.type = { in: rules.entityType };
    } else {
      whereClause.type = rules.entityType;
    }
  }
  if (rules.region && rules.region !== 'All') whereClause.state = { equals: rules.region, mode: 'insensitive' };
  if (rules.city && rules.city !== 'All') {
    if (Array.isArray(rules.city)) {
      if (rules.city.length > 0) whereClause.city = { in: rules.city, mode: 'insensitive' };
    } else {
      whereClause.city = { equals: rules.city, mode: 'insensitive' };
    }
  }
  if (rules.activityStatus && rules.activityStatus !== 'All') whereClause.verificationStatus = rules.activityStatus;
  
  if (rules.websiteStatus === 'NoWebsite') {
    if (!whereClause.AND) whereClause.AND = [];
    whereClause.AND.push({ OR: [{ website: null }, { website: '' }] });
  } else if (rules.websiteStatus === 'HasWebsite') {
    if (!whereClause.AND) whereClause.AND = [];
    whereClause.AND.push({ website: { not: null }, NOT: { website: '' } });
  }

  if (rules.algoStatus === 'HasAlgo') {
    if (!whereClause.AND) whereClause.AND = [];
    whereClause.AND.push({ sellsAlgoTrading: { contains: 'Yes', mode: 'insensitive' } });
  } else if (rules.algoStatus === 'NoAlgo') {
    if (!whereClause.AND) whereClause.AND = [];
    whereClause.AND.push({ OR: [{ sellsAlgoTrading: null }, { sellsAlgoTrading: '' }, { sellsAlgoTrading: { contains: 'No', mode: 'insensitive' } }] });
  }

  if (rules.exchangeName && rules.exchangeName !== 'All') {
    if (Array.isArray(rules.exchangeName)) {
      if (rules.exchangeName.length > 0) whereClause.exchangeName = { in: rules.exchangeName };
    } else {
      whereClause.exchangeName = rules.exchangeName;
    }
  }
  
  if (rules.otherListings === 'Yes') {
    if (!whereClause.AND) whereClause.AND = [];
    whereClause.AND.push({ otherListings: { not: null }, NOT: { otherListings: '' } });
  } else if (rules.otherListings === 'No') {
    if (!whereClause.AND) whereClause.AND = [];
    whereClause.AND.push({ OR: [{ otherListings: null }, { otherListings: '' }] });
  }

  return whereClause;
};

export const getLeadsForSegments = async (segments: any[]): Promise<{ id: number; email?: string | null; scrapedEmail?: string | null }[]> => {
  if (!segments || segments.length === 0) return [];

  const orClauses: any[] = [];
  let matchAllLeads = false;

  for (const segment of segments) {
    const rules = segment.rules as any || {};
    const whereClause = buildWhereClauseFromSegmentRules(rules);
    if (Object.keys(whereClause).length === 0) {
      matchAllLeads = true;
      break;
    } else {
      orClauses.push(whereClause);
    }
  }

  let leads: { id: number; email: string | null; scrapedEmail: string | null }[] = [];

  if (matchAllLeads) {
    leads = await prisma.lead.findMany({ select: { id: true, email: true, scrapedEmail: true } });
  } else if (orClauses.length > 0) {
    leads = await prisma.lead.findMany({
      where: { OR: orClauses },
      select: { id: true, email: true, scrapedEmail: true }
    });
  }

  // Priority Sort: 1) Valid @gmail.com, 2) Other valid emails, 3) Invalid/empty emails (at the end)
  leads.sort((a, b) => {
    const rankA = getEmailPriorityRank(a.email || a.scrapedEmail);
    const rankB = getEmailPriorityRank(b.email || b.scrapedEmail);
    if (rankA !== rankB) return rankA - rankB;
    const emailA = (a.email || a.scrapedEmail || '').toLowerCase();
    const emailB = (b.email || b.scrapedEmail || '').toLowerCase();
    return emailA.localeCompare(emailB);
  });

  return leads;
};

export const isLeadInSegment = (lead: any, rules: any): boolean => {
  if (!rules || typeof rules !== 'object' || Object.keys(rules).length === 0) return true;

  if (rules.openedOnly) {
    if (!['Opened', 'Clicked', 'Replied', 'Demo Requested'].includes(lead.engagementStatus)) return false;
  }
  if (rules.entityType && rules.entityType !== 'All') {
    if (Array.isArray(rules.entityType)) {
      if (rules.entityType.length > 0 && !rules.entityType.includes(lead.type)) return false;
    } else if (lead.type !== rules.entityType) {
      return false;
    }
  }
  if (rules.region && rules.region !== 'All') {
    if (Array.isArray(rules.region)) {
      if (rules.region.length > 0) {
        if (!lead.state || !rules.region.some((r: any) => typeof r === 'string' && r.toLowerCase() === lead.state.toLowerCase())) {
          return false;
        }
      }
    } else if (typeof rules.region === 'string') {
      if (!lead.state || lead.state.toLowerCase() !== rules.region.toLowerCase()) return false;
    }
  }
  if (rules.city && rules.city !== 'All') {
    if (Array.isArray(rules.city)) {
      if (rules.city.length > 0) {
        if (!lead.city || !rules.city.some((c: any) => typeof c === 'string' && c.toLowerCase() === lead.city.toLowerCase())) {
          return false;
        }
      }
    } else if (typeof rules.city === 'string') {
      if (!lead.city || lead.city.toLowerCase() !== rules.city.toLowerCase()) return false;
    }
  }
  if (rules.activityStatus && rules.activityStatus !== 'All') {
    if (lead.verificationStatus !== rules.activityStatus) return false;
  }
  if (rules.websiteStatus === 'NoWebsite') {
    if (lead.website && lead.website.trim() !== '') return false;
  } else if (rules.websiteStatus === 'HasWebsite') {
    if (!lead.website || lead.website.trim() === '') return false;
  }
  if (rules.algoStatus === 'HasAlgo') {
    if (!lead.sellsAlgoTrading || !lead.sellsAlgoTrading.toLowerCase().includes('yes')) return false;
  } else if (rules.algoStatus === 'NoAlgo') {
    if (lead.sellsAlgoTrading && lead.sellsAlgoTrading.toLowerCase().includes('yes')) return false;
  }
  if (rules.exchangeName && rules.exchangeName !== 'All') {
    if (lead.exchangeName !== rules.exchangeName) return false;
  }
  if (rules.otherListings === 'Yes') {
    if (!lead.otherListings || lead.otherListings.trim() === '') return false;
  } else if (rules.otherListings === 'No') {
    if (lead.otherListings && lead.otherListings.trim() !== '') return false;
  }

  return true;
};

// â”€â”€â”€ Connected Leads â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const getCampaignConnectedLeads = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const campaignId = parseInt(id as string);
  const runId = req.query.runId ? parseInt(req.query.runId as string) : undefined;

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: {
      segments: true,
      runs: true,
      leads: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          scrapedEmail: true,
          scrapedPhone: true,
          type: true,
          state: true,
          city: true,
          verificationStatus: true,
          website: true,
          sellsAlgoTrading: true,
          exchangeName: true,
          otherListings: true,
        }
      }
    }
  });

  if (!campaign) {
    throw new Error('Campaign not found');
  }

  const leadIds = campaign.leads.map(l => l.id);
  const messageSendByLeadId = new Map<number, any>();
  const CHUNK_SIZE = 500;

  for (let i = 0; i < leadIds.length; i += CHUNK_SIZE) {
    const chunk = leadIds.slice(i, i + CHUNK_SIZE);
    const chunkSends = await prisma.messageSend.findMany({
      where: {
        campaignId,
        leadId: { in: chunk },
        ...(runId ? { campaignRunId: runId } : {})
      },
      orderBy: { createdAt: 'desc' },
      distinct: ['leadId'],
      select: {
        id: true,
        leadId: true,
        status: true,
        sentAt: true,
        openedAt: true,
        createdAt: true,
        failureReason: true,
        events: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            eventType: true,
            metadataJson: true,
            createdAt: true,
          }
        },
        replies: {
          orderBy: { receivedAt: 'desc' },
          take: 1,
          select: {
            subject: true,
            body: true,
            receivedAt: true,
          }
        }
      }
    });

    for (const ms of chunkSends) {
      if (ms.leadId != null) {
        messageSendByLeadId.set(ms.leadId, ms);
      }
    }
  }

  const formattedLeads = campaign.leads.map(lead => {
    const lastMessageSend = messageSendByLeadId.get(lead.id);
    const lastEvent = lastMessageSend?.events[0];
    let latestReply: any = lastMessageSend?.replies?.[0] || null;
    
    if (lastEvent?.eventType === 'REPLY' && lastEvent?.metadataJson) {
      const meta = lastEvent.metadataJson as any;
      if (meta.text) {
        latestReply = {
          subject: 'WhatsApp Reply',
          body: meta.text,
          receivedAt: lastEvent.createdAt
        };
      }
    }
    
    let status = 'PENDING';
    if (latestReply) {
       status = 'REPLIED';
    } else if (lastEvent) {
       if (lastEvent.eventType === 'LIMIT_REACHED') {
         status = 'PENDING (Limit Exceeded)';
       } else {
         status = lastEvent.eventType;
       }
    } else if (lastMessageSend) {
       status = lastMessageSend.status;
    }

    const sentAt = lastMessageSend?.sentAt || null;
    const rawOpenedAt = lastMessageSend?.openedAt || null;
    const isSameMinuteOpen = Boolean(
      sentAt &&
      rawOpenedAt &&
      Math.floor(sentAt.getTime() / 60_000) === Math.floor(rawOpenedAt.getTime() / 60_000)
    );
    const openedAt = isSameMinuteOpen ? null : rawOpenedAt;

    if (isSameMinuteOpen && status === 'OPENED') {
      status = 'SENT';
    }

    const matchingSegmentNames = (campaign.segments || [])
      .filter((seg: any) => isLeadInSegment(lead, seg.rules))
      .map((seg: any) => seg.name);

    return {
      id: lead.id,
      name: lead.name,
      email: lead.email || lead.scrapedEmail,
      phone: lead.phone || lead.scrapedPhone,
      status: status,
      segments: matchingSegmentNames.length > 0 ? matchingSegmentNames : (campaign.segments?.map(s => s.name) || []),
      segmentDisplay: matchingSegmentNames.length > 0 ? matchingSegmentNames.join(', ') : (campaign.segments && campaign.segments.length > 0 ? campaign.segments.map(s => s.name).join(', ') : 'Manual Selection'),
      latestReply: latestReply || null,
      sentAt,
      openedAt,
      lastInteractionAt: latestReply?.receivedAt || lastEvent?.createdAt || lastMessageSend?.createdAt || null,
      failureReason: lastMessageSend?.failureReason || null
    };
  });

  // Priority Sort: 1) Valid @gmail.com, 2) Other valid email, 3) Invalid/empty email (at the end)
  formattedLeads.sort((a, b) => {
    const rankA = getEmailPriorityRank(a.email);
    const rankB = getEmailPriorityRank(b.email);
    if (rankA !== rankB) return rankA - rankB;
    return (a.email || '').toLowerCase().localeCompare((b.email || '').toLowerCase());
  });

  res.status(200).json({ data: formattedLeads, runs: campaign.runs, message: 'Connected leads retrieved successfully' });
});

export const createCampaign = asyncHandler(async (req: Request, res: Response) => {
  const { name, type, status, segmentIds, leadIds, description, channels, schedule, emailTemplateId, whatsappTemplateId, smsTemplateId, testFirstEmail } = req.body;

  if (!name || !type) {
    throw new Error('Name and type are required');
  }

  let parsedSchedule: Date | null = null;
  if (schedule) {
    const d = new Date(schedule);
    if (!isNaN(d.getTime())) {
      parsedSchedule = d;
    }
  }

  const data: any = { 
    name, 
    description,
    type, 
    channels,
    status: status || 'DRAFT',
    schedule: parsedSchedule,
    emailTemplateId: emailTemplateId ? parseInt(emailTemplateId) : null,
    whatsappTemplateId: whatsappTemplateId ? parseInt(whatsappTemplateId) : null,
    smsTemplateId: smsTemplateId ? parseInt(smsTemplateId) : null,
    testFirstEmail: testFirstEmail ? String(testFirstEmail).trim() : null,
    testFirstEmailSent: false,
  };

  // If segments are assigned, automatically fetch and connect all matching leads
  if (segmentIds && Array.isArray(segmentIds) && segmentIds.length > 0) {
    const segments = await prisma.segment.findMany({ 
      where: { id: { in: segmentIds.map(id => parseInt(id as any)) } } 
    });
    
    if (segments.length > 0) {
      data.segments = {
        connect: segments.map(s => ({ id: s.id }))
      };

      const matchingLeads = await getLeadsForSegments(segments);

      const allLeadIds = new Set<number>();
      matchingLeads.forEach(l => allLeadIds.add(l.id));
      if (leadIds && Array.isArray(leadIds)) {
        leadIds.forEach(id => allLeadIds.add(parseInt(id as any)));
      }

      if (allLeadIds.size > 0) {
        data.leads = {
          connect: Array.from(allLeadIds).map(id => ({ id }))
        };
      }
    }
  } else if (leadIds && Array.isArray(leadIds) && leadIds.length > 0) {
    data.leads = {
      connect: leadIds.map(id => ({ id: parseInt(id as any) }))
    };
  }

  const newCampaign = await prisma.campaign.create({
    data: {
      ...data,
      runs: {
        create: {
          runNumber: 1,
          status: 'PENDING'
        }
      },
      activityLogs: {
        create: {
          userId: (req as any).user?.id || 1,
          action: 'CAMPAIGN_CREATED',
          details: `Campaign created with status ${status || 'DRAFT'}`
        }
      }
    },
    include: {
      segments: { select: { id: true, name: true } },
      _count: { select: { leads: true } },
      runs: true
    }
  });

  res.status(201).json({ message: 'Campaign created successfully', data: newCampaign });
});

export const updateCampaign = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { name, type, status, segmentIds, leadIds, description, channels, schedule, testFirstEmail, testFirstEmailSent, emailTemplateId, whatsappTemplateId, smsTemplateId } = req.body;

  const dataToUpdate: any = { name, type, status, description, channels };
  if (schedule !== undefined) {
    if (schedule === null || schedule === '') {
      dataToUpdate.schedule = null;
    } else {
      const parsedDate = new Date(schedule);
      if (isNaN(parsedDate.getTime())) {
        res.status(400);
        throw new Error('Invalid schedule date format');
      }
      dataToUpdate.schedule = parsedDate;
    }
  }
  if (testFirstEmail !== undefined) {
    dataToUpdate.testFirstEmail = testFirstEmail ? String(testFirstEmail).trim() : null;
  }
  if (testFirstEmailSent !== undefined) {
    dataToUpdate.testFirstEmailSent = Boolean(testFirstEmailSent);
  }
  if (emailTemplateId !== undefined) dataToUpdate.emailTemplateId = emailTemplateId ? parseInt(emailTemplateId) : null;
  if (whatsappTemplateId !== undefined) dataToUpdate.whatsappTemplateId = whatsappTemplateId ? parseInt(whatsappTemplateId) : null;
  if (smsTemplateId !== undefined) dataToUpdate.smsTemplateId = smsTemplateId ? parseInt(smsTemplateId) : null;

  if (segmentIds !== undefined) {
    if (Array.isArray(segmentIds) && segmentIds.length > 0) {
      const segments = await prisma.segment.findMany({ 
        where: { id: { in: segmentIds.map(id => parseInt(id as any)) } } 
      });
      
      if (segments.length > 0) {
        dataToUpdate.segments = {
          set: segments.map(s => ({ id: s.id }))
        };

        const matchingLeads = await getLeadsForSegments(segments);

        const allLeadIds = new Set<number>();
        matchingLeads.forEach(l => allLeadIds.add(l.id));
        if (leadIds && Array.isArray(leadIds)) {
          leadIds.forEach(id => allLeadIds.add(parseInt(id as any)));
        }

        dataToUpdate.leads = {
          set: Array.from(allLeadIds).map(id => ({ id }))
        };
      }
    } else {
      dataToUpdate.segments = { set: [] };
      if (leadIds && Array.isArray(leadIds) && leadIds.length > 0) {
        dataToUpdate.leads = { set: leadIds.map(id => ({ id: parseInt(id as any) })) };
      } else {
        dataToUpdate.leads = { set: [] };
      }
    }
  } else if (leadIds !== undefined) {
    if (Array.isArray(leadIds) && leadIds.length > 0) {
      dataToUpdate.leads = { set: leadIds.map(id => ({ id: parseInt(id as any) })) };
    } else {
      dataToUpdate.leads = { set: [] };
    }
  }

  const campaign = await prisma.campaign.update({
    where: { id: parseInt(id as string) },
    data: {
      ...dataToUpdate,
      activityLogs: {
        create: {
          userId: (req as any).user?.id || 1,
          action: status && status !== 'DRAFT' && !name ? 'CAMPAIGN_STATUS_CHANGED' : 'CAMPAIGN_UPDATED',
          details: `Campaign ${status ? `status changed to ${status}` : 'updated'}`
        }
      }
    },
    include: {
      segments: { select: { id: true, name: true } },
      _count: { select: { leads: true } }
    }
  });

  res.status(200).json({ message: 'Campaign updated successfully', data: campaign });
});

export const deleteCampaign = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  await prisma.campaign.delete({
    where: { id: parseInt(id as string) }
  });

  res.status(200).json({ message: 'Campaign deleted successfully' });
});

export const addLeadsToCampaign = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { leadIds } = req.body;

  if (!leadIds || !Array.isArray(leadIds)) {
    throw new Error('leadIds must be an array');
  }

  const campaign = await prisma.campaign.update({
    where: { id: parseInt(id as string) },
    data: {
      leads: {
        connect: leadIds.map((leadId: number) => ({ id: leadId }))
      }
    },
    include: {
      _count: { select: { leads: true } }
    }
  });

  res.status(200).json({ message: 'Leads added to campaign successfully', data: campaign });
});

export const removeLeadFromCampaign = asyncHandler(async (req: Request, res: Response) => {
  const { id, leadId } = req.params;

  const campaign = await prisma.campaign.update({
    where: { id: parseInt(id as string) },
    data: {
      leads: {
        disconnect: { id: parseInt(leadId as string) }
      }
    },
    include: {
      _count: { select: { leads: true } }
    }
  });

  res.status(200).json({ message: 'Lead removed from campaign successfully', data: campaign });
});

export const getCampaignStats = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const campaignId = parseInt(id as string);
  
  const messageSends = await prisma.messageSend.findMany({
    where: { campaignId },
    select: { id: true }
  });
  
  const messageSendIds = messageSends.map(ms => ms.id);
  
  const engagements = await prisma.engagementEvent.groupBy({
    by: ['eventType'],
    where: { messageSendId: { in: messageSendIds } },
    _count: {
      eventType: true
    }
  });

  res.status(200).json({ data: { sends: [], engagements } });
});

export const getCampaignLogs = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 10;
  const skip = (page - 1) * limit;

  const [logsRaw, total] = await Promise.all([
    prisma.engagementEvent.findMany({
      where: { messageSend: { campaignId: parseInt(id as string) } },
      include: {
        messageSend: {
          include: {
            lead: {
              select: { id: true, name: true, email: true, phone: true }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.engagementEvent.count({
      where: { messageSend: { campaignId: parseInt(id as string) } }
    })
  ]);

  const logs = logsRaw.map(log => ({
    ...log,
    lead: log.messageSend?.lead,
    campaignId: log.messageSend?.campaignId
  }));

  res.status(200).json({
    data: logs,
    meta: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    }
  });
});

import { toggleEngine, getEngineState } from '../services/campaignRunner.service';

export const getEngineStatus = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json({ data: { isRunning: await getEngineState() } });
});

export const toggleEngineStatus = asyncHandler(async (req: any, res: Response) => {
  const { isRunning } = req.body;
  const newState = await toggleEngine(Boolean(isRunning));
  
  await prisma.activityLog.create({
    data: {
      userId: req.user?.id,
      action: newState ? 'ENGINE_STARTED' : 'ENGINE_STOPPED',
      details: `Campaign Automation Engine was ${newState ? 'started' : 'stopped'} by ${req.user?.name || 'User'}`,
    }
  });

  res.status(200).json({ data: { isRunning: newState }, message: newState ? 'Engine started' : 'Engine stopped' });
});

export const getEngineLogs = asyncHandler(async (req: Request, res: Response) => {
  const logs = await prisma.activityLog.findMany({
    where: {
      action: {
        in: ['ENGINE_STARTED', 'ENGINE_STOPPED']
      }
    },
    include: {
      user: { select: { id: true, name: true, email: true } }
    },
    orderBy: { createdAt: 'desc' },
    take: 100
  });
  res.status(200).json({ data: logs, message: 'Engine logs retrieved successfully' });
});

export const sendManualMessage = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { leadId, channel, templateId, message } = req.body;

  if (!leadId || !channel) {
    throw new Error('leadId and channel are required');
  }

  const lead = await prisma.lead.findUnique({ where: { id: parseInt(leadId as string) } });
  if (!lead) throw new Error('Lead not found');

  let content = message || '';
  let subject = 'Message from AlgoConnect';

  if (templateId) {
    const template = await prisma.messageTemplate.findUnique({ where: { id: parseInt(templateId) } });
    if (template) {
      content = template.content;
      subject = template.subject || subject;
    }
  }

  if (!content) {
    throw new Error('Message content is required');
  }

  content = content
    .replace(/{{name}}/g, lead.name || '')
    .replace(/{{contact_name}}/g, lead.contactPerson || lead.name || '')
    .replace(/{{company}}/g, lead.name || '');

  let recipient = '';
  const providerMessageId = `manual-${Date.now()}`;
  let htmlSent = '';

  if (channel === 'EMAIL') {
    recipient = lead.email || lead.scrapedEmail || lead.email2 || '';
    if (!recipient) throw new Error('Lead has no email address');

    // Generate tracking URL (fallback to localhost for local testing)
    const sysBackendUrl = await getSystemSetting('BACKEND_URL');
    const backendUrl = sysBackendUrl || 'http://localhost:7700';
    const trackingPixel = `<img src="${backendUrl}/api/track/open/${providerMessageId}" width="1" height="1" style="display:none;" alt="" />`;
    
    htmlSent = `<div style="font-family: sans-serif; white-space: pre-wrap;">${content}</div>${trackingPixel}`;

    try {
      const sender = await getEmailSenderId();
      await sendEmail({
        from: `"Deepmind Infotech" <` + (sender) + `>`,
        to: recipient,
        subject,
        html: htmlSent,
        messageId: `${providerMessageId}@algoconnect.local`
      });
    } catch (err: any) {
      const msg = await prisma.messageSend.create({
        data: {
          leadId: lead.id,
          campaignId: parseInt(id as string),
          channel,
          subject,
          status: 'FAILED',
          providerMessageId: `manual-failed-${Date.now()}`
        }
      });
      await prisma.engagementEvent.create({
        data: {
          messageSendId: msg.id,
          eventType: 'FAILED',
          metadataJson: { isManual: true, error: err.message }
        }
      });
     
    }
  } else {
    // For SMS/Whatsapp, ensure phone exists
    recipient = lead.phone || lead.scrapedPhone || lead.phone2 || '';
    if (!recipient) throw new Error(`Lead has no phone number for ${channel}`);
    htmlSent = content;
   
  }

  const msg = await prisma.messageSend.create({
    data: {
      leadId: parseInt(leadId as string),
      campaignId: parseInt(id as string),
      channel,
      subject,
      status: 'SENT',
      providerMessageId
    }
  });

  await prisma.engagementEvent.create({
    data: {
      messageSendId: msg.id,
      eventType: 'SENT',
      metadataJson: { isManual: true }
    }
  });

  res.status(200).json({ message: 'Message sent successfully', data: msg });
});

export const resendCampaign = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const campaignId = parseInt(id as string);

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { runs: true }
  });

  if (!campaign) throw new Error('Campaign not found');

  const maxRunNumber = campaign.runs.length > 0 
    ? Math.max(...campaign.runs.map((r: any) => r.runNumber)) 
    : 0;
  
  const previousRun = campaign.runs.find((r: any) => r.runNumber === maxRunNumber);
  const previousRunId = previousRun ? previousRun.id : undefined;

  // We find leads from the previous run (or campaign generally if no runs)
  // whose status in the last messageSend is NOT REPLIED, BOUNCED, FAILED
  const recentMessages = await prisma.messageSend.findMany({
    where: { 
      campaignId,
      ...(previousRunId ? { campaignRunId: previousRunId } : {}) 
    },
    distinct: ['leadId'],
    orderBy: { createdAt: 'desc' }
  });

  const leadsToResend = recentMessages
    .filter((msg: any) => !['REPLIED', 'BOUNCED', 'FAILED'].includes(msg.status))
    .map((msg: any) => msg.leadId);

  if (leadsToResend.length === 0) {
    return res.status(200).json({ message: 'No eligible leads found for resending' });
  }

  // Create new run
  const newRun = await prisma.campaignRun.create({
    data: {
      campaignId,
      runNumber: maxRunNumber + 1,
      status: 'PENDING'
    }
  });

  // Create new messageSends for this run (they will be picked up by the automation engine)
  const newMessageSends = leadsToResend.map((leadId: number) => ({
    campaignId,
    campaignRunId: newRun.id,
    leadId,
    channel: campaign.channels ? (campaign.channels as any[])[0] : 'EMAIL',
    status: 'QUEUED'
  }));

  await prisma.messageSend.createMany({
    data: newMessageSends
  });

  res.status(200).json({ message: 'Campaign resend scheduled successfully', data: newRun });
});

export const getCampaignActivityLogs = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const logs = await prisma.activityLog.findMany({
    where: { campaignId: parseInt(id as string) },
    include: {
      user: { select: { id: true, name: true, email: true } }
    },
    orderBy: { createdAt: 'desc' }
  });
  res.status(200).json({ data: logs });
});
