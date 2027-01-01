import { Request, Response } from 'express';
import prisma from '../models/prismaClient';
import { asyncHandler } from '../utils/asyncHandler';
import { sendEmail, getEmailSenderId } from '../utils/emailService';
import { whatsappService } from '../services/whatsapp.service';

export const getTemplates = asyncHandler(async (req: Request, res: Response) => {
  const templates = await prisma.messageTemplate.findMany({
    orderBy: { createdAt: 'desc' }
  });
  res.status(200).json({ data: templates, message: 'Templates retrieved successfully' });
});

export const getTemplateById = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const template = await prisma.messageTemplate.findUnique({
    where: { id: parseInt(id as string) }
  });
  
  if (!template) {
    throw new Error('Template not found');
  }
  
  res.status(200).json({ data: template, message: 'Template retrieved successfully' });
});

export const createTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { name, content, type, subject, status, isShared, designJson } = req.body;
  
  if (!name || !content || !type) {
    throw new Error('Name, content, and type are required');
  }
  
  const newTemplate = await prisma.messageTemplate.create({
    data: {
      name,
      content,
      designJson: designJson || null,
      type,
      subject,
      status: status || 'PENDING',
      isShared: isShared || false
    }
  });
  
  res.status(201).json({ data: newTemplate, message: 'Template created successfully' });
});

export const updateTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { name, content, type, subject,status, isShared, designJson } = req.body;
  
  const template = await prisma.messageTemplate.update({
    where: { id: parseInt(id as string) },
    data: {
      name,
      content,
      ...(designJson !== undefined && { designJson }),
      type,
      status,
      isShared,
      subject
    }
  });
  
  res.status(200).json({ data: template, message: 'Template updated successfully' });
});

export const deleteTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  
  await prisma.messageTemplate.delete({
    where: { id: parseInt(id as string) }
  });
  
  res.status(200).json({ message: 'Template deleted successfully' });
});

export const testTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { recipient } = req.body;
  const userId = (req as any).user?.id ?? null;

  const template = await prisma.messageTemplate.findUnique({
    where: { id: parseInt(id as string) }
  });

  if (!template) {
    throw new Error('Template not found');
  }
  
  if (!recipient) {
    throw new Error('Recipient is required');
  }

  const messageId = `test_${Date.now()}@algoconnect.local`;

  let metaResult: any = null;

  try {
    if (template.type === 'EMAIL') {
      const sender = await getEmailSenderId();
      const attachments = Array.isArray((template.designJson as any)?.attachments)
        ? (template.designJson as any).attachments
        : undefined;
      await sendEmail({
        from: `"Test Sender" <${sender}>`,
        to: recipient,
        subject: template.subject || 'Test Template Email',
        html: template.content,
        attachments,
        messageId
      });
    } else if (template.type === 'WHATSAPP') {
      const designJson = (template.designJson as any) || {};
      const languageCode = (req.body.languageCode as string) || designJson.languageCode || 'en';
      const bodyParams: string[] = Array.isArray(req.body.bodyParams)
        ? req.body.bodyParams.map((p: any) => String(p ?? ''))
        : Array.isArray(designJson.bodyParams)
        ? designJson.bodyParams.map((p: any) => String(p ?? ''))
        : [];
      if (template.status === 'APPROVED') {
        metaResult = await whatsappService.sendTemplateMessage(recipient, template.name, languageCode, bodyParams);
      } else {
        metaResult = await whatsappService.sendMessage(recipient, template.content);
      }
    } else {
      throw new Error('Unsupported template type for testing');
    }

    const waMessageId = metaResult?.messages?.[0]?.id || metaResult?.id?._serialized || null;
    const waMessageStatus = metaResult?.messages?.[0]?.message_status || null;

    await prisma.activityLog.create({
      data: {
        userId,
        action: 'TEST_TEMPLATE_SENT',
        details: `Sent test ${template.type} template "${template.name}" to ${recipient}${waMessageStatus ? ` (${waMessageStatus})` : ''}`,
        changes: JSON.stringify({
          templateId: template.id,
          templateName: template.name,
          type: template.type,
          recipient,
          subject: template.subject || null,
          status: 'SENT',
          messageId: template.type === 'EMAIL' ? messageId : waMessageId,
          metaMessageStatus: waMessageStatus
        })
      }
    });
  } catch (err: any) {
    await prisma.activityLog.create({
      data: {
        userId,
        action: 'TEST_TEMPLATE_FAILED',
        details: `Failed to send test ${template.type} template "${template.name}" to ${recipient}`,
        changes: JSON.stringify({
          templateId: template.id,
          templateName: template.name,
          type: template.type,
          recipient,
          subject: template.subject || null,
          status: 'FAILED',
          error: err?.message || String(err)
        })
      }
    });
    throw err;
  }

  res.status(200).json({
    message: 'Test message sent successfully',
    data: {
      messageId: template.type === 'EMAIL' ? messageId : (metaResult?.messages?.[0]?.id || null),
      metaMessageStatus: metaResult?.messages?.[0]?.message_status || null,
    }
  });
});
