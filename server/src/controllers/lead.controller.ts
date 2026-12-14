import { Request, Response } from 'express';
import prisma from '../models/prismaClient';
import { asyncHandler } from '../utils/asyncHandler';
import { messagingGateway } from '../services/messagingGateway.service';
import { SocketService } from '../services/socket.service';
import { RoutingService } from '../services/routing.service';
import { findWebsiteFromSearch, scrapeWebsiteContactInfo } from '../services/leadScrape.service';

export const sendDirectMessage = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { channel = 'EMAIL', subject, body, templateId, recipientEmail } = req.body;

  const lead = await prisma.lead.findUnique({
    where: { id: parseInt(id as string) }
  });

  if (!lead) {
    res.status(404).json({ message: 'Lead not found' });
    return;
  }

  let targetRecipient = '';
  if (channel === 'EMAIL') {
    targetRecipient = recipientEmail || lead.email || (lead as any).scrapedEmail;
    if (!targetRecipient) {
      res.status(400).json({ message: 'No email address available to send to' });
      return;
    }
  } else if (channel === 'WHATSAPP' || channel === 'SMS') {
    targetRecipient = lead.phone || lead.phone2 || (lead as any).scrapedPhone;
    if (!targetRecipient) {
      res.status(400).json({ message: 'No phone number available to send to' });
      return;
    }
  }

  let finalContent = body;
  let finalSubject = subject;
  
  if (templateId) {
    const template = await prisma.messageTemplate.findUnique({
      where: { id: parseInt(templateId) }
    });
    
    if (template && template.content) {
      finalContent = template.content.replace(/{{name}}/gi, lead.name || 'there');
      if (!finalSubject && template.subject) {
        finalSubject = template.subject;
      }
    }
  }

  const result = await messagingGateway.sendMessage({
    leadId: lead.id,
    channel: channel as 'EMAIL' | 'SMS' | 'WHATSAPP',
    recipient: targetRecipient,
    content: finalContent,
    htmlContent: finalContent,
    subject: finalSubject || 'Message from AlgoConnect',
    templateId: templateId ? parseInt(templateId) : undefined
  });

  if (!result.success) {
    res.status(500).json({ message: `Failed to send ${channel}`, error: result.error });
    return;
  }

  res.status(200).json({ message: `${channel} sent successfully`, messageId: result.messageId });
});

export const getLeadMessageHistory = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  
  const messages = await prisma.messageSend.findMany({
    where: { leadId: parseInt(id as string) },
    orderBy: { createdAt: 'desc' },
    include: {
      events: { orderBy: { createdAt: 'desc' } },
      replies: { orderBy: { receivedAt: 'desc' } }
    }
  });

  res.status(200).json({ data: messages, message: 'Message history retrieved successfully' });
});

export const importLeads = asyncHandler(async (req: Request, res: Response) => {
  const { leads } = req.body;
  const userId = req.user?.id;
  
  if (!leads || !Array.isArray(leads)) {
    throw new Error('Please provide an array of leads');
  }

  const createdLeads = await prisma.lead.createMany({
    data: leads.map(lead => ({
      name: lead.name,
      email: lead.email,
      email2: lead.email2,
      phone: lead.phone,
      phone2: lead.phone2,
      registrationNo: lead.registrationNo,
      contactPerson: lead.contactPerson,
      address: lead.address,
      city: lead.city,
      state: lead.state,
      pincode: lead.pincode,
      fax: lead.fax,
      validity: lead.validity,
      exchangeName: lead.exchangeName,
      tradeName: lead.tradeName,
      source: lead.source || 'IMPORT',
      type: lead.type || 'Manual',
      salesStage: lead.salesStage || 'New',
      verificationStatus: lead.verificationStatus || 'Imported',
      engagementStatus: lead.engagementStatus || 'Not Engaged',
      consentStatus: lead.consentStatus || 'Unknown'
    })),
    skipDuplicates: true
  });

  if (userId && createdLeads.count > 0) {
    await prisma.activityLog.create({
      data: {
        userId,
        action: 'IMPORTED_LEADS',
        details: `Imported ${createdLeads.count} leads`,
      }
    });
  }

  // Auto-route the newly imported leads
  try {
    const newLeadRecords = await prisma.lead.findMany({
      where: {
        createdAt: { gte: new Date(Date.now() - 10000) }, // Roughly leads just created
      },
      select: { id: true },
      take: createdLeads.count,
      orderBy: { id: 'desc' }
    });
    const newLeadIds = newLeadRecords.map(l => l.id);
    await RoutingService.autoAssignLeadsBulk(newLeadIds);
  } catch (err) {
    console.error('Auto-routing failed during import:', err);
  }

  res.status(200).json({ message: 'Leads imported successfully', count: createdLeads.count });
});

export const getLeads = asyncHandler(async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 50;
  const search = (req.query.search as string) || '';
  
  // Status filters
  const unifiedStatus = (req.query.unifiedStatus as string) || 'All';
  const salesStage = (req.query.salesStage as string) || 'All';
  const verificationStatus = (req.query.verificationStatus as string) || 'All';
  const engagementStatus = (req.query.engagementStatus as string) || 'All';
  const consentStatus = (req.query.consentStatus as string) || 'All';
  const type = (req.query.type as string) || 'All';
  const state = (req.query.state as string) || 'All';
  const city = (req.query.city as string) || 'All';
  const websiteStatus = (req.query.websiteStatus as string) || 'All';
  const sellsAlgoTrading = (req.query.sellsAlgoTrading as string) || 'All';
  const exchangeName = (req.query.exchangeName as string) || 'All';
  const otherListings = (req.query.otherListings as string) || 'All';
  const campaignStatus = (req.query.campaignStatus as string) || 'All';
  const dataFilter = (req.query.dataFilter as string) || 'All';

  const skip = (page - 1) * limit;
  const where: any = {};
  
  if (salesStage && salesStage !== 'All') where.salesStage = salesStage;
  
  if (unifiedStatus && unifiedStatus !== 'All') {
    switch(unifiedStatus) {
      case 'NEW':
        where.salesStage = 'New';
        break;
      case 'CONTACTED':
        where.salesStage = 'Contacted';
        break;
      case 'FOLLOW_UP':
        where.salesStage = 'Follow-up';
        break;
      case 'CONTACTED_OR_FOLLOW_UP':
        where.salesStage = { in: ['Contacted', 'Follow-up'] };
        break;
      case 'QUALIFIED':
        where.salesStage = 'Qualified';
        break;
      case 'NEGOTIATION':
        where.salesStage = 'Negotiation';
        break;
      case 'WON':
        where.salesStage = 'Client Won';
        break;
      case 'LOST':
        where.salesStage = 'Client Lost';
        break;
      case 'DNC':
        where.salesStage = 'Do Not Contact';
        break;
      case 'UNVERIFIED':
        where.verificationStatus = 'Unverified';
        break;
      case 'ENGAGED':
        where.engagementStatus = { not: 'Not Engaged' };
        break;
      case 'BOUNCED':
        where.OR = [
          { engagementStatus: 'Bounced' },
          { messageSends: { some: { status: 'BOUNCED' } } }
        ];
        break;
      case 'NOT_BOUNCED':
        where.AND = [
          { engagementStatus: { not: 'Bounced' } },
          { messageSends: { none: { status: 'BOUNCED' } } }
        ];
        break;
      case 'IMPORTED':
        where.verificationStatus = 'Imported';
        break;
      case 'INVALID':
        where.verificationStatus = { in: ['Likely Inactive', 'Duplicate'] };
        break;
      case 'OVERDUE':
        const startOfDay = new Date(); 
        startOfDay.setHours(0, 0, 0, 0);
        where.nextFollowUpAt = { lt: startOfDay };
        break;
      default:
        where.status = unifiedStatus;
    }
  }
  
  if (verificationStatus && verificationStatus !== 'All') where.verificationStatus = verificationStatus;
  


  if (engagementStatus && engagementStatus !== 'All') {
    if (engagementStatus === 'BOUNCED' || engagementStatus === 'Bounced') {
      where.OR = [
        { engagementStatus: 'Bounced' },
        { messageSends: { some: { status: 'BOUNCED' } } }
      ];
    } else if (engagementStatus === 'NOT_BOUNCED' || engagementStatus === 'Not Bounced' || engagementStatus === 'NotBounced') {
      where.AND = [
        { engagementStatus: { not: 'Bounced' } },
        { messageSends: { none: { status: 'BOUNCED' } } }
      ];
    } else {
      where.engagementStatus = engagementStatus;
    }
  }
  if (consentStatus && consentStatus !== 'All') where.consentStatus = consentStatus;
  if (type && type !== 'All') where.type = type;
  if (state && state !== 'All') where.state = state;
  if (city && city !== 'All') where.city = city;
  
  if (dataFilter === 'NoWebsite') {
    if (!where.AND) where.AND = [];
    where.AND.push({
      OR: [{ website: null }, { website: '' }]
    });
  } else if (dataFilter === 'HasWebsite') {
    if (!where.AND) where.AND = [];
    where.AND.push({
      website: { not: null },
      NOT: { website: '' }
    });
  } else if (dataFilter === 'OwnWebsite') {
    if (!where.AND) where.AND = [];
    where.AND.push({
      website: { not: null },
      NOT: { website: '' },
      hasOwnWebsite: true
    });
  } else if (dataFilter === 'CommonWebsite') {
    if (!where.AND) where.AND = [];
    where.AND.push({
      website: { not: null },
      NOT: { website: '' },
      OR: [
        { hasOwnWebsite: false },
        { enrichmentNotes: 'Common Website' }
      ]
    });
  } else if (dataFilter === 'MissingEmail') {
    if (!where.AND) where.AND = [];
    where.AND.push({ OR: [{ email: null }, { email: '' }] });
    where.AND.push({ OR: [{ scrapedEmail: null }, { scrapedEmail: '' }] });
  } else if (dataFilter === 'MissingEmail2') {
    if (!where.AND) where.AND = [];
    where.AND.push({ OR: [{ email2: null }, { email2: '' }] });
  } else if (dataFilter === 'MissingPhone') {
    if (!where.AND) where.AND = [];
    where.AND.push({ OR: [{ phone: null }, { phone: '' }] });
    where.AND.push({ OR: [{ scrapedPhone: null }, { scrapedPhone: '' }] });
  }
  
  if (sellsAlgoTrading === 'Yes') {
    if (!where.AND) where.AND = [];
    where.AND.push({ sellsAlgoTrading: { contains: 'Yes', mode: 'insensitive' } });
  } else if (sellsAlgoTrading === 'No') {
    if (!where.AND) where.AND = [];
    where.AND.push({
      OR: [
        { sellsAlgoTrading: null },
        { sellsAlgoTrading: '' },
        { sellsAlgoTrading: { contains: 'No', mode: 'insensitive' } }
      ]
    });
  }

  if (exchangeName && exchangeName !== 'All') {
    where.exchangeName = exchangeName;
  }
  
  if (otherListings === 'Yes') {
    if (!where.AND) where.AND = [];
    where.AND.push({
      otherListings: { not: null },
      NOT: { otherListings: '' }
    });
  } else if (otherListings === 'No') {
    if (!where.AND) where.AND = [];
    where.AND.push({
      OR: [
        { otherListings: null },
        { otherListings: '' }
      ]
    });
  }
  
  if (campaignStatus && campaignStatus !== 'All') {
    if (campaignStatus === 'PENDING' || campaignStatus === 'QUEUED') {
      where.messageSends = { some: { status: 'QUEUED' } };
    } else {
      where.messageSends = { some: { status: campaignStatus } };
    }
  }
  
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { email2: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
      { phone2: { contains: search, mode: 'insensitive' } },
      { registrationNo: { contains: search, mode: 'insensitive' } },
      { city: { contains: search, mode: 'insensitive' } },
      { state: { contains: search, mode: 'insensitive' } }
    ];
  }

  const sortBy = (req.query.sortBy as string) || 'createdAt';
  const order = (req.query.order as string) || 'desc';

  const allowedSortFields = ['createdAt', 'name', 'leadScore'];
  const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'createdAt';
  const sortOrder = order === 'asc' ? 'asc' : 'desc';

  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { [sortField]: sortOrder },
      skip,
      take: limit,
      include: {
        user: { select: { id: true, name: true } },
        messageSends: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { status: true, channel: true, createdAt: true }
        }
      }
    }),
    prisma.lead.count({ where })
  ]);

  res.status(200).json({ 
    data: leads, 
    message: 'List of leads retrieved successfully',
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    }
  });
});

export const createLead = asyncHandler(async (req: Request, res: Response) => {
  const { 
    name, email, email2, phone, phone2, status, salesStage, verificationStatus, engagementStatus, consentStatus, 
    registrationNo, contactPerson, address, city, state, pincode, fax, validity, exchangeName, tradeName, source, type,
    website, linkedin, twitter, facebook, servicesSummary, productsOffered, sellsAlgoTrading, brokerPartner, companySizeEstimate, enrichmentNotes, logoUrl
  } = req.body;
  const userId = req.user?.id;

  if (!name) {
    throw new Error('Lead name is required');
  }

  const newLead = await prisma.lead.create({
    data: {
      name, email, email2, phone, phone2, registrationNo, contactPerson, address, city, state, pincode, fax, validity, exchangeName, tradeName, 
      source: source || 'MANUAL', 
      type: type || 'Manual',
      status: status || 'IMPORTED',
      salesStage: salesStage || 'New',
      verificationStatus: verificationStatus || 'Unverified',
      engagementStatus: engagementStatus || 'Not Engaged',
      consentStatus: consentStatus || 'Unknown',
      website, linkedin, twitter, facebook, servicesSummary, productsOffered, sellsAlgoTrading, brokerPartner, companySizeEstimate, enrichmentNotes, logoUrl
    }
  });

  if (userId) {
    await prisma.activityLog.create({
      data: {
        userId,
        leadId: newLead.id,
        action: 'CREATED_LEAD',
        details: 'Manually created lead'
      }
    });
  }

  // Notify system admins about the new lead
  const admins = await prisma.user.findMany({
    where: { role: { name: 'System Admin' } }
  });
  
  for (const admin of admins) {
    if (admin.id !== userId) { // Don't notify the person who created it if they are an admin
      const notif = await prisma.notification.create({
        data: {
          userId: admin.id,
          title: 'New Lead Created',
          message: `Lead "${newLead.name}" was just created by ${(req.user as any)?.name || 'a user'}.`,
          type: 'LEAD_CREATED',
          relatedEntityId: newLead.id,
          relatedEntity: 'Lead'
        }
      });
      SocketService.sendToUser(admin.id, 'new_notification', notif);
    }
  }

  // Auto-route the new lead
  try {
    await RoutingService.autoAssignLead(newLead.id);
  } catch (err) {
    console.error('Auto-routing failed for new lead:', err);
  }

  res.status(201).json({ message: 'Lead created successfully', data: newLead });
});

export const getLeadById = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const lead = await prisma.lead.findUnique({
    where: { id: parseInt(id as string) },
    include: {
      user: { select: { id: true, name: true } }
    }
  });

  if (!lead) {
    throw new Error('Lead not found');
  }

  res.status(200).json({ message: 'Lead fetched successfully', data: lead });
});

export const updateLead = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { 
    name, email, email2, phone, phone2, status, salesStage, verificationStatus, engagementStatus, consentStatus, 
    registrationNo, contactPerson, address, city, state, pincode, fax, validity, exchangeName, tradeName, source, type,
    website, linkedin, twitter, facebook, servicesSummary, productsOffered, sellsAlgoTrading, brokerPartner, companySizeEstimate, enrichmentNotes, logoUrl,
    userId: assignedUserId
  } = req.body;
  const currentUserId = req.user?.id;

  if (!id) {
    throw new Error('Lead ID is required');
  }

  const leadId = parseInt(id as string);
  const existingLead = await prisma.lead.findUnique({ where: { id: leadId } });
  
  if (!existingLead) {
    throw new Error('Lead not found');
  }

  const updatedLead = await prisma.lead.update({
    where: { id: leadId },
    data: {
      name, email, email2, phone, phone2, status, salesStage, verificationStatus, engagementStatus, consentStatus, registrationNo, contactPerson, address, city, state, pincode, fax, validity, exchangeName, tradeName, source, type,
      website, linkedin, twitter, facebook, servicesSummary, productsOffered, sellsAlgoTrading, brokerPartner, companySizeEstimate, enrichmentNotes, logoUrl,
      ...(assignedUserId !== undefined && { userId: assignedUserId ? parseInt(assignedUserId as string) : null })
    },
    include: {
      user: { select: { id: true, name: true } }
    }
  });

  // Track changes
  if (currentUserId) {
    const changes: any = {};
    if (salesStage && existingLead.salesStage !== salesStage) changes.salesStage = { from: existingLead.salesStage, to: salesStage };
    if (verificationStatus && existingLead.verificationStatus !== verificationStatus) changes.verificationStatus = { from: existingLead.verificationStatus, to: verificationStatus };
    if (engagementStatus && existingLead.engagementStatus !== engagementStatus) changes.engagementStatus = { from: existingLead.engagementStatus, to: engagementStatus };
    if (consentStatus && existingLead.consentStatus !== consentStatus) changes.consentStatus = { from: existingLead.consentStatus, to: consentStatus };
    
    if (Object.keys(changes).length > 0) {
      await prisma.activityLog.create({
        data: {
          userId: currentUserId,
          leadId,
          action: 'UPDATED_STATUSES',
          details: 'Updated lead statuses',
          changes: JSON.stringify(changes)
        }
      });
    }
  }

  // Check for status change notification (notify admins when status changes)
  if (status && existingLead.status !== status) {
    const admins = await prisma.user.findMany({
      where: { role: { name: 'System Admin' } }
    });
    
    for (const admin of admins) {
      if (admin.id !== currentUserId) {
        const notif = await prisma.notification.create({
          data: {
            userId: admin.id,
            title: 'Lead Status Changed',
            message: `Status for "${updatedLead.name}" was changed to ${status} by ${(req.user as any)?.name || 'a user'}.`,
            type: 'STATUS_CHANGED',
            relatedEntityId: updatedLead.id,
            relatedEntity: 'Lead'
          }
        });
        SocketService.sendToUser(admin.id, 'new_notification', notif);
      }
    }
  }

  // Check for assignment change notification
  if (assignedUserId !== undefined && existingLead.userId !== assignedUserId && assignedUserId !== null) {
    // Notify the newly assigned user
    if (assignedUserId !== currentUserId) {
      const notif = await prisma.notification.create({
        data: {
          userId: assignedUserId,
          title: 'New Lead Assigned',
          message: `Lead "${updatedLead.name}" has been assigned to you by ${(req.user as any)?.name || 'a user'}.`,
          type: 'LEAD_ASSIGNED',
          relatedEntityId: updatedLead.id,
          relatedEntity: 'Lead'
        }
      });
      SocketService.sendToUser(assignedUserId, 'new_notification', notif);
    }
  }

  res.status(200).json({ message: 'Lead updated successfully', data: updatedLead });
});

export const deleteLead = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = req.user?.id;

  if (!id) {
    throw new Error('Lead ID is required');
  }

  await prisma.lead.delete({
    where: { id: parseInt(id as string) }
  });

  if (userId) {
    await prisma.activityLog.create({
      data: {
        userId,
        action: 'DELETED_LEAD',
        details: `Deleted lead ID: ${id}`
      }
    });
  }

  res.status(200).json({ message: 'Lead deleted successfully' });
});

export const getLeadLogs = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const logs = await prisma.activityLog.findMany({
    where: { leadId: parseInt(id as string, 10) },
    orderBy: { createdAt: 'desc' },
    include: {
      user: {
        select: {
          name: true,
          role: {
            select: { name: true }
          }
        }
      }
    }
  });

  res.status(200).json({ data: logs, message: 'Logs retrieved successfully' });
});

export const getFilterOptions = asyncHandler(async (req: Request, res: Response) => {
  const stateQuery = req.query.state as string;

  // Fetch distinct states
  const statesObj = await prisma.lead.findMany({
    where: { state: { not: null } },
    select: { state: true },
    distinct: ['state'],
    orderBy: { state: 'asc' }
  });
  
  // Fetch distinct cities
  const citiesObj = await prisma.lead.findMany({
    where: { 
      city: { not: null },
      ...(stateQuery && stateQuery !== 'All' ? { state: stateQuery } : {})
    },
    select: { city: true },
    distinct: ['city'],
    orderBy: { city: 'asc' }
  });
  
  // Fetch distinct types (Entity Types)
  const typesObj = await prisma.lead.findMany({
    select: { type: true },
    distinct: ['type'],
    orderBy: { type: 'asc' }
  });

  // Fetch distinct exchanges
  const exchangesObj = await prisma.lead.findMany({
    where: { 
      exchangeName: { not: null },
      NOT: { exchangeName: '' }
    },
    select: { exchangeName: true },
    distinct: ['exchangeName'],
    orderBy: { exchangeName: 'asc' }
  });

  const states = statesObj.map(s => s.state).filter(Boolean);
  const cities = citiesObj.map(c => c.city).filter(Boolean);
  const types = typesObj.map(t => t.type).filter(Boolean);
  const exchanges = exchangesObj.map(e => e.exchangeName).filter(Boolean);

  res.status(200).json({ data: { states, cities, types, exchanges }, message: 'Filter options retrieved' });
});

import fs from 'fs';
import path from 'path';
import * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';

export const uploadChunk = asyncHandler(async (req: Request, res: Response) => {
  const file = req.file;
  const { filename, chunkIndex, totalChunks } = req.body;

  if (!file) throw new Error('Chunk file missing');
  
  const uploadDir = path.join(process.cwd(), 'uploads');
  const tempFilePath = path.join(uploadDir, `${filename}.tmp`);
  
  // Append chunk to temp file
  const chunkData = fs.readFileSync(file.path);
  fs.appendFileSync(tempFilePath, chunkData);
  fs.unlinkSync(file.path); // Delete multer's uploaded chunk

  if (Number(chunkIndex) === Number(totalChunks) - 1) {
    // Final chunk
    const finalFilePath = path.join(uploadDir, filename);
    fs.renameSync(tempFilePath, finalFilePath);
    res.status(200).json({ message: 'File upload complete', filename });
  } else {
    res.status(200).json({ message: 'Chunk uploaded successfully' });
  }
});

export const checkExistingRegNos = asyncHandler(async (req: Request, res: Response) => {
  const { regNos } = req.body;
  if (!Array.isArray(regNos) || regNos.length === 0) {
    return res.status(200).json({ existing: [] });
  }

  // Filter out any empty/undefined ones
  const validRegNos = regNos.filter(r => typeof r === 'string' && r.trim() !== '');

  if (validRegNos.length === 0) {
    return res.status(200).json({ existing: [] });
  }

  const existingLeads = await prisma.lead.findMany({
    where: {
      registrationNo: { in: validRegNos }
    },
    select: {
      registrationNo: true
    }
  });

  const existing = existingLeads
    .map(l => l.registrationNo)
    .filter(Boolean) as string[];

  return res.status(200).json({ existing });
});

const inferLeadTypeFromRegNo = (regNo?: string, fallbackType?: string): string => {
  if (!regNo) return fallbackType || 'Manual';
  const upper = regNo.trim().toUpperCase();
  if (upper.startsWith('INH')) return 'Research Analyst (RA)';
  if (upper.startsWith('INA')) return 'Investment Adviser (IA)';
  if (upper.startsWith('INP')) return 'Portfolio Manager';
  if (upper.startsWith('INZ') || upper.startsWith('INB')) return 'Stock Broker';
  if (upper.startsWith('INR')) return 'Registrar & Transfer Agent';
  if (upper.startsWith('INM')) return 'Merchant Banker';
  if (upper.startsWith('IN/REIT') || upper.startsWith('IN/SMREIT')) return 'REIT';
  if (upper.startsWith('IN/VCF')) return 'Venture Capital Fund';
  if (upper.startsWith('IN/KRA')) return 'KYC Registration Agency';
  if (upper.startsWith('IN/ERP')) return 'ESG Rating Provider';
  if (upper.startsWith('IN/VM')) return 'Vault Manager';
  return fallbackType || 'SEBI Intermediary';
};

export const processFile = asyncHandler(async (req: Request, res: Response) => {
  const { filename, entityType, mappings } = req.body;
  const userId = req.user?.id;
  const filePath = path.join(process.cwd(), 'uploads', filename);

  if (!fs.existsSync(filePath)) {
    throw new Error('File not found on server');
  }

  // Determine file type (CSV, XLS, or XLSX)
  const lowerName = filename.toLowerCase();
  const isCsv = lowerName.endsWith('.csv');
  const isXls = lowerName.endsWith('.xls');

  let importedCount = 0;
  let batch: any[] = [];
  const BATCH_SIZE = 5000;
  const seenRegNos = new Set<string>(); // dedup within this import session

  const insertBatch = async () => {
    if (batch.length === 0) return;

    // Collect registrationNos in this batch that are not null/undefined
    const regNosInBatch = batch
      .map(r => r.registrationNo)
      .filter((r): r is string => !!r);

    // Find which ones already exist in the DB
    let alreadyInDb = new Set<string>();
    if (regNosInBatch.length > 0) {
      const existing = await prisma.lead.findMany({
        where: { registrationNo: { in: regNosInBatch } },
        select: { registrationNo: true },
      });
      existing.forEach(r => { if (r.registrationNo) alreadyInDb.add(r.registrationNo); });
    }

    // Keep only rows that are truly new
    const newRows = batch.filter(r => {
      if (!r.registrationNo) return true; // no regNo → always insert
      return !alreadyInDb.has(r.registrationNo);
    });

    if (newRows.length > 0) {
      const result = await prisma.lead.createMany({
        data: newRows,
        skipDuplicates: true,
      });
      importedCount += result.count;
    }
    batch = [];
  };

  try {
    if (isCsv) {
      throw new Error('CSV stream parsing not yet implemented, please use XLSX or XLS.');
    } else if (isXls) {
      // Old .xls files cannot be streamed (binary OLE format). We must use SheetJS in memory.
      const workbook = XLSX.readFile(filePath);
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const rawJson = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
      
      let isHeaderFound = false;
      let headerRowNumber = 1;
      
      for (let i = 0; i < rawJson.length; i++) {
        const rowValues = rawJson[i];
        
        if (!isHeaderFound) {
          if (rowValues && rowValues.length > 0) {
            const rowStrings = rowValues.map(v => String(v || '').trim().toLowerCase());
            if (rowStrings.some(c => c.includes('name') || c.includes('email') || c.includes('registration'))) {
              isHeaderFound = true;
              headerRowNumber = i;
            }
          }
          continue;
        }
        
        // Map row using indices provided by frontend
        const getVal = (idx?: number) => idx !== undefined && rowValues[idx] ? String(rowValues[idx]).trim() : undefined;
        
        const name = getVal(mappings.nameCol);
        if (!name || name === 'Unknown Entity' || name === '') continue; // Skip empty rows

        const regNo = getVal(mappings.regNoCol);
        if (mappings.regNoCol !== undefined && !regNo) continue; // Skip rows without Registration No.
        if (regNo && seenRegNos.has(regNo)) continue; // Skip intra-file duplicates
        if (regNo) seenRegNos.add(regNo);
        
        batch.push({
          name,
          registrationNo: getVal(mappings.regNoCol),
          contactPerson: getVal(mappings.contactPersonCol),
          email: getVal(mappings.emailCol),
          phone: getVal(mappings.phoneCol),
          city: getVal(mappings.cityCol),
          state: getVal(mappings.stateCol),
          pincode: getVal(mappings.pincodeCol),
          address: getVal(mappings.addressCol),
          fax: getVal(mappings.faxCol),
          validity: getVal(mappings.validityCol),
          exchangeName: getVal(mappings.exchangeNameCol),
          tradeName: getVal(mappings.tradeNameCol),
          source: 'IMPORT',
          type: inferLeadTypeFromRegNo(regNo, entityType),
          salesStage: 'New',
          verificationStatus: 'Imported',
          engagementStatus: 'Not Engaged',
          consentStatus: 'Unknown'
        });

        if (batch.length >= BATCH_SIZE) {
          await insertBatch();
        }
      }
      
      // Insert remaining
      await insertBatch();

    } else {
      // .xlsx processing using streaming
      const options = {
        sharedStrings: 'cache',
        hyperlinks: 'ignore',
        worksheets: 'emit'
      };
      
      const workbookReader = new ExcelJS.stream.xlsx.WorkbookReader(filePath, options as any);
      
      let isHeaderFound = false;
      let headerRowNumber = 1;
      
      for await (const worksheetReader of workbookReader) {
        for await (const row of worksheetReader) {
          if (!isHeaderFound) {
            // Check if this row looks like the header based on mappings
            const rowValues = row.values as any[];
            if (rowValues && rowValues.length > 0) {
              const rowStrings = rowValues.map(v => String(v || '').trim().toLowerCase());
              if (rowStrings.some(c => c.includes('name') || c.includes('email') || c.includes('registration'))) {
                isHeaderFound = true;
                headerRowNumber = row.number;
              }
            }
            continue;
          }
          
          if (row.number > headerRowNumber) {
            const rowValues = row.values as any[];
            
            // Map row using indices provided by frontend
            const getVal = (idx?: number) => idx !== undefined && rowValues[idx + 1] ? String(rowValues[idx + 1]).trim() : undefined;
            
            const name = getVal(mappings.nameCol);
            if (!name || name === 'Unknown Entity' || name === '') continue; // Skip empty rows

            const regNo = getVal(mappings.regNoCol);
            if (mappings.regNoCol !== undefined && !regNo) continue; // Skip rows without Registration No.
        if (regNo && seenRegNos.has(regNo)) continue; // Skip intra-file duplicates
            if (regNo) seenRegNos.add(regNo);

            batch.push({
              name,
              registrationNo: getVal(mappings.regNoCol),
              contactPerson: getVal(mappings.contactPersonCol),
              email: getVal(mappings.emailCol),
              phone: getVal(mappings.phoneCol),
              city: getVal(mappings.cityCol),
              state: getVal(mappings.stateCol),
              pincode: getVal(mappings.pincodeCol),
              address: getVal(mappings.addressCol),
              fax: getVal(mappings.faxCol),
              validity: getVal(mappings.validityCol),
              exchangeName: getVal(mappings.exchangeNameCol),
              tradeName: getVal(mappings.tradeNameCol),
              source: 'IMPORT',
              type: inferLeadTypeFromRegNo(regNo, entityType),
              salesStage: 'New',
              verificationStatus: 'Imported',
              engagementStatus: 'Not Engaged',
              consentStatus: 'Unknown'
            });

            if (batch.length >= BATCH_SIZE) {
              await insertBatch();
            }
          }
        }
        break; // Only parse the first worksheet
      }
      
      // Insert remaining
      await insertBatch();
    }
  } catch (error: any) {
    throw new Error(`Failed to process streaming file: ${error.message}`);
  } finally {
    // Delete file to save space
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  if (userId && importedCount > 0) {
    await prisma.activityLog.create({
      data: {
        userId,
        action: 'IMPORTED_LEADS',
        details: `Imported ${importedCount} leads via streaming file upload`,
      }
    });
  }

  res.status(200).json({ message: 'File processed and leads imported successfully', count: importedCount });
});

// --- RE-SCRAPE BOUNCED LEADS CONTROLLER ---
export const rescrapeBouncedLeads = asyncHandler(async (req: Request, res: Response) => {
  const { leadIds, type = 'bounced' } = req.body;

  const whereClause: any = {};

  if (Array.isArray(leadIds) && leadIds.length > 0) {
    whereClause.id = { in: leadIds.map(Number) };
  } else {
    if (type === 'failed') {
      whereClause.messageSends = { some: { status: 'FAILED' } };
    } else {
      whereClause.OR = [
        { engagementStatus: 'Bounced' },
        { messageSends: { some: { status: 'BOUNCED' } } }
      ];
    }
  }

  const bouncedLeads = await prisma.lead.findMany({
    where: whereClause,
    orderBy: { updatedAt: 'desc' }
  });

  if (bouncedLeads.length === 0) {
    return res.status(200).json({
      message: 'No bounced leads found to re-scrape.',
      data: {
        totalBounced: 0,
        rescrapedCount: 0,
        newEmailsFoundCount: 0,
        updatedLeads: []
      },
      processedCount: 0,
      updatedCount: 0,
      updatedLeads: []
    });
  }

  let updatedCount = 0;
  const updatedLeads: any[] = [];

  const isValidEmailFormat = (emailStr?: string | null): boolean => {
    if (!emailStr) return false;
    const clean = emailStr.trim().toLowerCase();
    if (clean.length < 6 || !clean.includes('@') || !clean.includes('.')) return false;
    if (clean.includes('mailer-daemon') || clean.includes('postmaster') || clean.includes('wixpress') || clean.includes('sentry') || clean.includes('example.com')) return false;
    if (/\.(png|jpg|jpeg|gif|svg|css|js|webp)$/i.test(clean)) return false;
    return true;
  };

  const fetchPageContent = async (urlStr: string, timeoutMs = 3000): Promise<string> => {
    try {
      const httpModule = urlStr.startsWith('https') ? require('https') : require('http');
      return await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(''), timeoutMs);
        const req = httpModule.get(urlStr, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } }, (res: any) => {
          let data = '';
          res.on('data', (chunk: any) => { data += chunk; if (data.length > 200000) res.destroy(); });
          res.on('end', () => { clearTimeout(timer); resolve(data); });
        });
        req.on('error', () => { clearTimeout(timer); resolve(''); });
      });
    } catch {
      return '';
    }
  };

  for (const lead of bouncedLeads) {
    try {
      const bouncedEmail = (lead.email || '').toLowerCase().trim();
      let newEmailFound: string | null = null;
      let discoverySource = '';

      // 1. Check secondary email2 or existing scrapedEmail if different from bounced email
      if (lead.email2 && isValidEmailFormat(lead.email2) && lead.email2.toLowerCase().trim() !== bouncedEmail) {
        newEmailFound = lead.email2.trim();
        discoverySource = 'Secondary Email Record (email2)';
      } else if (lead.scrapedEmail && isValidEmailFormat(lead.scrapedEmail) && lead.scrapedEmail.toLowerCase().trim() !== bouncedEmail) {
        newEmailFound = lead.scrapedEmail.trim();
        discoverySource = 'Existing Scraped Record';
      }

      // 2. If website exists, scrape domain contact page for candidate emails
      if (!newEmailFound && lead.website) {
        let domain = lead.website.trim().toLowerCase();
        if (!domain.startsWith('http')) domain = `https://${domain}`;

        const html = await fetchPageContent(domain, 3000);
        const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
        const matched = html.match(emailRegex) || [];

        const validCandidates = matched.map(e => e.trim().toLowerCase()).filter(e => {
          return isValidEmailFormat(e) && e !== bouncedEmail;
        });

        if (validCandidates.length > 0) {
          const domainName = domain.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
          const domainMatch = validCandidates.find(e => e.includes(domainName));
          newEmailFound = domainMatch || validCandidates[0];
          discoverySource = `Web Scraped from (${domainName})`;
        }
      }

      // 3. Fallback: Domain pattern generation if website is valid corporate domain
      if (!newEmailFound && lead.website) {
        const cleanDomain = lead.website.replace(/^https?:\/\/(www\.)?/, '').split('/')[0].trim();
        if (cleanDomain && !cleanDomain.includes('gmail') && !cleanDomain.includes('yahoo') && !cleanDomain.includes('hotmail')) {
          const standardCandidates = [`info@${cleanDomain}`, `contact@${cleanDomain}`, `support@${cleanDomain}`, `compliance@${cleanDomain}`];
          const availableCandidate = standardCandidates.find(c => c.toLowerCase() !== bouncedEmail);
          if (availableCandidate) {
            newEmailFound = availableCandidate;
            discoverySource = `Generated Domain Contact (${cleanDomain})`;
          }
        }
      }

      // If new email was found:
      // 1. Move old bounced email to email2
      // 2. Set new discovered email as primary email 1 so campaign sending uses the new email
      // 3. Reset engagementStatus to 'Not Engaged' so lead becomes active again
      if (newEmailFound) {
        updatedCount++;

        const oldBouncedEmail = lead.email || '';

        const updateData: any = {
          email: newEmailFound,
          email2: oldBouncedEmail || lead.email2,
          scrapedEmail: newEmailFound,
          engagementStatus: 'Not Engaged'
        };

        await prisma.lead.update({
          where: { id: lead.id },
          data: updateData
        });

        // Reset MessageSend campaign statuses from BOUNCED to PENDING so campaign runner can re-attempt sending with the new email
        await prisma.messageSend.updateMany({
          where: {
            leadId: lead.id,
            status: { in: ['BOUNCED', 'FAILED'] }
          },
          data: {
            status: 'PENDING',
            bouncedAt: null,
            failedAt: null
          }
        });

        await prisma.activityLog.create({
          data: {
            userId: (req as any).user?.id || 1,
            action: 'RESCRAPED_BOUNCED_LEAD',
            details: `Re-scraped new email for Bounced Lead #${lead.id} (${lead.name}). Primary email updated to: ${newEmailFound}, old bounced email moved to email2: (${oldBouncedEmail}). Engagement status & campaign message status reset to PENDING.`
          }
        });

        updatedLeads.push({
          id: lead.id,
          name: lead.name,
          oldEmail: oldBouncedEmail || 'N/A',
          bouncedEmail: oldBouncedEmail || 'N/A',
          newEmail: newEmailFound,
          source: discoverySource,
          status: 'Not Engaged (Active)'
        });
      }
    } catch (err: any) {
      console.error(`Error rescraping lead #${lead.id}:`, err);
    }
  }

  // Sync any remaining MessageSend records for non-bounced leads
  await prisma.messageSend.updateMany({
    where: {
      status: 'BOUNCED',
      lead: {
        engagementStatus: { not: 'Bounced' }
      }
    },
    data: {
      status: 'PENDING',
      bouncedAt: null
    }
  });

  res.status(200).json({
    message: `Re-scraping complete! Processed ${bouncedLeads.length} bounced leads. Found ${updatedCount} new alternative email addresses.`,
    data: {
      totalBounced: bouncedLeads.length,
      rescrapedCount: bouncedLeads.length,
      newEmailsFoundCount: updatedCount,
      updatedLeads
    },
    processedCount: bouncedLeads.length,
    updatedCount,
    updatedLeads
  });
});

// --- SCRAPE INDIVIDUAL LEAD CONTACT INFO (mode-aware: email | phone | both) ---
export const scrapeLeadContactInfo = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const leadId = parseInt(id as string);
  // mode: 'email' | 'phone' | 'both'  (default = 'both' for backward compat)
  const mode = ((req.body?.mode || req.query?.mode) as string) || 'both';

  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return res.status(404).json({ message: 'Lead not found' });

  const updateData: any = {};
  let website = (lead.website || '').trim();
  let websiteDiscovered = false;

  // ── 1. Discover website if missing ──────────────────────────────────────────
  if (!website) {
    const discovered = await findWebsiteFromSearch(lead.name, lead.registrationNo);
    if (discovered) {
      website = discovered;
      websiteDiscovered = true;
      updateData.website = discovered;
      updateData.hasOwnWebsite = true;
    }
  }

  if (!website) {
    return res.status(400).json({
      message: 'No website on this lead, and website search did not find one. Add a website and try again.',
      data: lead, emailFound: null, phoneFound: null, websiteFound: null,
    });
  }

  // ── 2. Fetch all pages ───────────────────────────────────────────────────────
  const { fetchPageContent, extractEmails, extractPhones } = await import('../services/leadScrape.service');
  const CONTACT_PATHS = ['/', '/contact', '/contact-us', '/contactus', '/about', '/about-us'];

  const normalizeUrl = (raw: string) => (/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  const base = normalizeUrl(website);
  let origin = base;
  try { origin = new URL(base).origin; } catch { /* keep base */ }

  const pages = [...new Set(CONTACT_PATHS.map(p => p === '/' ? base : `${origin}${p}`))];
  const htmlChunks = await Promise.all(pages.map(u => fetchPageContent(u, 8000)));
  const html = htmlChunks.filter(Boolean).join('\n');

  if (!html && !websiteDiscovered) {
    return res.status(500).json({
      message: 'Failed to fetch website content or website is unreachable.',
      data: lead, emailFound: null, phoneFound: null, websiteFound: null,
    });
  }

  // ── 3. Build sets of already-known values so we can SKIP them ────────────────
  const knownEmails = new Set(
    [lead.email, lead.email2, lead.scrapedEmail].filter(Boolean).map(e => e!.trim().toLowerCase())
  );
  const knownPhones = new Set(
    [lead.phone, lead.phone2, lead.scrapedPhone].filter(Boolean).map(p => p!.replace(/[\s\-]/g, ''))
  );

  // ── 4. Extract candidates ────────────────────────────────────────────────────
  const allEmails = extractEmails(html, origin);   // already sorted: domain-match first
  const allPhones = extractPhones(html);

  // Pick first one NOT already known
  const newEmail = allEmails.find(e => !knownEmails.has(e)) || null;
  const newPhone = allPhones.find(p => !knownPhones.has(p.replace(/[\s\-]/g, ''))) || null;

  // ── 5. Apply changes based on mode ──────────────────────────────────────────
  let emailResult: string | null = null;
  let phoneResult: string | null = null;
  let wasBounced = lead.engagementStatus === 'Bounced';

  if (mode === 'email' || mode === 'both') {
    if (newEmail) {
      emailResult = newEmail;
      updateData.scrapedEmail = newEmail;
      
      if (lead.email) {
        // Shift existing email to email2
        updateData.email2 = lead.email;
      }
      // Always make the new email primary so next campaign uses it
      updateData.email = newEmail;
      updateData.isEnriched = true;

      // Clear bounce status if it was bounced, because we have a new email now
      if (wasBounced) {
        updateData.engagementStatus = 'New';
      }
    }
  }

  if (mode === 'phone' || mode === 'both') {
    if (newPhone) {
      phoneResult = newPhone;
      updateData.scrapedPhone = newPhone;
      
      if (lead.phone) {
        // Shift existing phone to phone2
        updateData.phone2 = lead.phone;
      }
      // Always make the new phone primary
      updateData.phone = newPhone;
      updateData.isEnriched = true;
    }
  }

  // ── 6. Save & log ─────────────────────────────────────────────────────────────
  const foundAnything = Object.keys(updateData).length > 0;
  const updatedLead = foundAnything
    ? await prisma.lead.update({ where: { id: leadId }, data: updateData })
    : lead;

  // Clear historical BOUNCED messages so the lead completely leaves the "Bounced" tab
  if (emailResult) {
    await prisma.messageSend.updateMany({
      where: { leadId, status: 'BOUNCED' },
      data: { status: 'RESOLVED_BOUNCE' }
    });
  }

  const parts = [
    websiteDiscovered ? `Website: ${website}.` : '',
    emailResult ? `Email: ${emailResult}.` : '',
    phoneResult ? `Phone: ${phoneResult}.` : '',
  ].filter(Boolean);

  await prisma.activityLog.create({
    data: {
      userId: req.user?.id || 1,
      action: 'SCRAPED_CONTACT_INFO',
      details: `Scraped Lead #${lead.id} [mode=${mode}]. ${parts.join(' ') || 'No new contact info found (all already saved or none found).'}`,
    },
  });

  // Build a human-friendly message about what was skipped
  let message: string;
  if (parts.length) {
    message = `✅ Scraping successful. ${parts.join(' ')}`;
  } else if (mode === 'email' && allEmails.length > 0) {
    message = `No NEW email found — all ${allEmails.length} scraped email(s) already saved (${allEmails.slice(0, 2).join(', ')}).`;
  } else if (mode === 'phone' && allPhones.length > 0) {
    message = `No NEW phone found — all ${allPhones.length} scraped phone(s) already saved.`;
  } else {
    message = 'Scraped website but no new contact info was found.';
  }

  return res.status(200).json({
    message,
    data: updatedLead,
    emailFound: emailResult,
    phoneFound: phoneResult,
    websiteFound: websiteDiscovered ? website : null,
    // Extra info for frontend
    allEmailsFound: allEmails,
    allPhonesFound: allPhones,
    skippedEmails: allEmails.filter(e => knownEmails.has(e)),
    skippedPhones: allPhones.filter(p => knownPhones.has(p.replace(/[\s\-]/g, ''))),
  });
});

// --- LEAD MANAGEMENT STATS ---
export const getLeadManagementStats = asyncHandler(async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 50;
  const tab = (req.query.tab as string) || 'all'; // 'all' | 'bounced' | 'failed'
  const search = (req.query.search as string) || '';
  const salesStage = (req.query.salesStage as string) || 'All';
  const state = (req.query.state as string) || 'All';
  const bounceReason = req.query.bounceReason as string | undefined;
  const skip = (page - 1) * limit;

  // --- Aggregated counts ---
  const [totalLeads, bouncedLeads, failedLeads, noWebsiteLeads] = await Promise.all([
    prisma.lead.count(),
    prisma.lead.count({
      where: {
        OR: [
          { engagementStatus: 'Bounced' },
          { messageSends: { some: { status: 'BOUNCED' } } }
        ]
      }
    }),
    prisma.lead.count({
      where: { messageSends: { some: { status: 'FAILED' } } }
    }),
    prisma.lead.count({
      where: { OR: [{ website: null }, { website: '' }] }
    })
  ]);

  // --- Tab-specific lead list ---
  let andClauses: any[] = [];

  if (search) {
    andClauses.push({
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
      ]
    });
  }

  if (salesStage && salesStage !== 'All') {
    andClauses.push({ salesStage });
  }

  if (state && state !== 'All') {
    andClauses.push({ state });
  }

  if (tab === 'bounced') {
    if (bounceReason && bounceReason !== 'All') {
      andClauses.push({
        messageSends: { some: { status: 'BOUNCED', failureReason: bounceReason } }
      });
    } else {
      andClauses.push({
        OR: [
          { engagementStatus: 'Bounced' },
          { messageSends: { some: { status: 'BOUNCED' } } }
        ]
      });
    }
  } else if (tab === 'failed') {
    if (bounceReason && bounceReason !== 'All') {
      andClauses.push({
        messageSends: { some: { status: 'FAILED', failureReason: bounceReason } }
      });
    } else {
      andClauses.push({
        messageSends: { some: { status: 'FAILED' } }
      });
    }
  } else if (tab === 'nowebsite') {
    andClauses.push({
      OR: [{ website: null }, { website: '' }]
    });
  }

  const whereClause = andClauses.length > 0 ? { AND: andClauses } : {};

  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where: whereClause,
      orderBy: { updatedAt: 'desc' },
      skip,
      take: limit,
      include: {
        user: { select: { id: true, name: true } },
        messageSends: {
          where: tab === 'bounced'
            ? { status: 'BOUNCED' }
            : tab === 'failed'
              ? { status: 'FAILED' }
              : {},
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            status: true,
            channel: true,
            failureReason: true,
            bouncedAt: true,
            failedAt: true,
            sentAt: true,
            createdAt: true,
          }
        }
      }
    }),
    prisma.lead.count({ where: whereClause })
  ]);

  res.status(200).json({
    message: 'Lead management stats fetched successfully',
    stats: { totalLeads, bouncedLeads, failedLeads, noWebsiteLeads },
    data: leads,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    }
  });
});


export const bulkFindWebsites = asyncHandler(async (req: Request, res: Response) => {
  const { leadIds, filters } = req.body;
  const hasIds = Array.isArray(leadIds) && leadIds.length > 0;

  const unscrapedCondition = {
    AND: [
      { OR: [{ scrapedEmail: null }, { scrapedEmail: '' }] },
      { OR: [{ scrapedPhone: null }, { scrapedPhone: '' }] },
    ],
  };

  const filterWhere: any = { ...unscrapedCondition };
  if (hasIds) {
    filterWhere.id = { in: leadIds };
  } else if (filters) {
    if (filters.state) filterWhere.state = filters.state;
    if (filters.city) filterWhere.city = filters.city;
    if (filters.type) filterWhere.type = filters.type;
    if (filters.status) filterWhere.salesStage = filters.status;
    if (filters.search) {
      filterWhere.AND.push({
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { email: { contains: filters.search, mode: 'insensitive' } },
          { registrationNo: { contains: filters.search, mode: 'insensitive' } },
        ],
      });
    }
  }

  const leads = await prisma.lead.findMany({
    where: filterWhere,
    take: hasIds ? undefined : 500,
  });

  let foundCount = 0;
  const CONCURRENCY = 20;
  for (let i = 0; i < leads.length; i += CONCURRENCY) {
    const chunk = leads.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (lead) => {
        try {
          const site = lead.website || (await findWebsiteFromSearch(lead.name, lead.registrationNo));
          if (site) {
            const contact = await scrapeWebsiteContactInfo(site);
            await prisma.lead.update({
              where: { id: lead.id },
              data: {
                website: site,
                hasOwnWebsite: true,
                ...(contact.emailFound ? { scrapedEmail: contact.emailFound, email2: contact.emailFound } : {}),
                ...(contact.phoneFound ? { scrapedPhone: contact.phoneFound, phone2: contact.phoneFound } : {}),
              },
            });
            foundCount++;
          }
        } catch (error: any) {
          console.error(`Failed to scrape for ${lead.id}`, error);
        }
      })
    );
  }

  res.status(200).json({
    message: `Scraped ${foundCount} out of ${leads.length} unscraped leads.`,
    foundCount,
  });
});

