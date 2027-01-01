import prisma from '../models/prismaClient';
import { sendEmail, getEmailSenderId } from '../utils/emailService';
import { SocketService } from './socket.service';
import { getSystemSetting } from '../controllers/settings.controller';

export interface SendMessageOptions {
  leadId: number;
  campaignId?: number;
  campaignRunId?: number;
  templateId?: number;
  channel: 'EMAIL' | 'WHATSAPP' | 'SMS';
  recipient: string;
  content: string;      // plain/HTML body
  subject?: string;     // email subject
  htmlContent?: string; // full rendered HTML (optional, fallback to content)
  attachments?: any[];  // file attachments array
  messageSendId?: number; // pass existing ID if retrying a PENDING message
}

let emailCooldownUntil = 0;

const getNextHourTimestamp = (): number => {
  const next = new Date();
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);
  return next.getTime();
};

export const messagingGateway = {
  async sendMessage(options: SendMessageOptions) {

    const providerMessageId = `auto_${options.channel.toLowerCase()}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let msgId: number | null = options.messageSendId || null;

    try {
      // 1. Create or Update the MessageSend record first so we have the ID for tracking
      if (msgId) {
        const existing = await prisma.messageSend.findUnique({ where: { id: msgId } });
        if (existing && existing.status === 'SENT') {
          return { success: true, messageId: existing.id, alreadySent: true };
        }
        
        await prisma.messageSend.update({
          where: { id: msgId },
          data: {
            status: 'SENT',
            sentAt: new Date(),
            providerMessageId
          }
        });
      } else {
        const msg = await prisma.messageSend.create({
          data: {
            ...(options.campaignId ? { campaignId: options.campaignId } : {}),
            ...(options.campaignRunId ? { campaignRunId: options.campaignRunId } : {}),
            leadId: options.leadId,
            channel: options.channel,
            subject: options.subject || null,
            templateId: options.templateId,
            status: 'SENT',
            sentAt: new Date(),
            providerMessageId
          }
        });
        msgId = msg.id;
      }



      // Update Lead engagementStatus if it's currently 'Not Engaged'
      const lead = await prisma.lead.findUnique({ where: { id: options.leadId } });
      
      let finalContent = options.content;
      let finalHtmlContent = options.htmlContent || options.content;
      let finalSubject = options.subject;

      if (lead) {
        if (lead.engagementStatus === 'Not Engaged') {
          await prisma.lead.update({
            where: { id: options.leadId },
            data: { engagementStatus: 'Sent' }
          });
        }

        // Variable Substitution
        const replacements: Record<string, string> = {
          '{{name}}': lead.name || '',
          '{{contact_person}}': lead.contactPerson || lead.name || '',
          '{{email}}': lead.email || '',
          '{{phone}}': lead.phone || '',
          '{{city}}': lead.city || '',
          '{{company}}': lead.name || ''
        };

        for (const [key, value] of Object.entries(replacements)) {
          const regex = new RegExp(key, 'gi');
          finalContent = finalContent.replace(regex, value);
          if (finalHtmlContent) finalHtmlContent = finalHtmlContent.replace(regex, value);
          if (finalSubject) finalSubject = finalSubject.replace(regex, value);
        }
      }

      // 2. Dispatch real message if channel is EMAIL
      if (options.channel === 'EMAIL') {
        if (Date.now() < emailCooldownUntil) {
          const err: any = new Error('Hourly SMTP rate limit cooldown active until next hour');
          err.statusCode = 429;
          throw err;
        }
        const sysBackendUrl = await getSystemSetting('BACKEND_URL');
        const backendUrl = sysBackendUrl || 'http://localhost:7700';
        
        // Rewrite links for click tracking
        const hrefRegex = /<a\s+(?:[^>]*?\s+)?href=(["'])(.*?)\1/gi;
        let match;
        let modifiedHtmlContent = finalHtmlContent;

        while ((match = hrefRegex.exec(finalHtmlContent)) !== null) {
          const originalQuote = match[1];
          const originalUrl = match[2];
          if (originalUrl.startsWith('mailto:') || originalUrl.startsWith('tel:') || originalUrl.startsWith('#')) continue;

          // Create tracking string
          const trackingUrlId = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
          
          await prisma.emailLinkTracking.create({
            data: {
              messageSendId: msgId,
              originalUrl: originalUrl,
              trackingUrl: trackingUrlId
            }
          });
          
          const newUrl = `${backendUrl}/api/track/click/${trackingUrlId}`;
          modifiedHtmlContent = modifiedHtmlContent.replace(`href=${originalQuote}${originalUrl}${originalQuote}`, `href=${originalQuote}${newUrl}${originalQuote}`);
        }
        finalHtmlContent = modifiedHtmlContent;

        const trackingPixel = `<img src="${backendUrl}/api/track/open/${providerMessageId}" width="1" height="1" style="display:none;" alt="" />`;

        finalHtmlContent = `<div style="font-family: sans-serif;">${finalHtmlContent}</div>${trackingPixel}`;

        const sender = await getEmailSenderId();
        await sendEmail({
         from: `"Deepmind Infotech" <` + (sender) + `>`,
          to: options.recipient,
          subject: finalSubject,
          html: finalHtmlContent,
          messageId: `${providerMessageId}@algoconnect.local`,
          attachments: options.attachments || []
        });
        
        // Notify user about automated send if triggered by campaign
        if (options.campaignId && lead && lead.userId) {
          const notif = await prisma.notification.create({
            data: {
              userId: lead.userId,
              title: 'Automated Email Sent',
              message: `Email "${finalSubject}" was sent to ${lead.name}.`,
              type: 'EMAIL_SENT',
              relatedEntityId: msgId,
              relatedEntity: 'MessageSend'
            }
          });
          SocketService.sendToUser(lead.userId, 'new_notification', notif);
        }
      } else if (options.channel === 'WHATSAPP') {
        const { whatsappService } = require('./whatsapp.service');
        let response;

        const template = options.templateId
          ? await prisma.messageTemplate.findUnique({ where: { id: options.templateId } })
          : null;

        let waMetaMessageId: string | null = null;
        let waMetaMessageStatus: string | null = null;

        if (template && template.status === 'APPROVED') {
          const designJson = (template.designJson as any) || {};
          const languageCode = designJson.languageCode || 'en';
          const rawBodyParams: any[] = Array.isArray(designJson.bodyParams) ? designJson.bodyParams : [];
          const bodyParams = rawBodyParams.map((p: any) => {
            let val = String(p ?? '');
            if (lead) {
              val = val
                .replace(/\{\{name\}\}/gi, lead.name || '')
                .replace(/\{\{contact_person\}\}/gi, lead.contactPerson || lead.name || '')
                .replace(/\{\{email\}\}/gi, lead.email || '')
                .replace(/\{\{phone\}\}/gi, lead.phone || '')
                .replace(/\{\{city\}\}/gi, lead.city || '')
                .replace(/\{\{company\}\}/gi, lead.name || '');
            }
            return val;
          });
          response = await whatsappService.sendTemplateMessage(
            options.recipient,
            template.name,
            languageCode,
            bodyParams
          );
        } else {
          response = await whatsappService.sendMessage(options.recipient, finalContent);
        }

        waMetaMessageId = response?.messages?.[0]?.id || response?.id?._serialized || null;
        waMetaMessageStatus = response?.messages?.[0]?.message_status || null;

        if (msgId && waMetaMessageId) {
          await prisma.messageSend.update({
            where: { id: msgId },
            data: {
              providerMessageId: waMetaMessageId,
              ...(waMetaMessageStatus === 'held_for_quality_assessment'
                ? { failureReason: 'Meta status: held_for_quality_assessment' }
                : {}),
            },
          });
        }
        
        if (options.campaignId && lead && lead.userId) {
          const notif = await prisma.notification.create({
            data: {
              userId: lead.userId,
              title: 'Automated WhatsApp Sent',
              message: `WhatsApp message was sent to ${lead.name}.`,
              type: 'SYSTEM',
              relatedEntityId: msgId,
              relatedEntity: 'MessageSend'
            }
          });
          SocketService.sendToUser(lead.userId, 'new_notification', notif);
        }
      }

      const sentDetails = {
        recipient: options.recipient,
        subject: finalSubject || null,
        htmlContent: finalHtmlContent,
        templateId: options.templateId,
      };

      // 3. Log SENT event
      const sentEvent = await prisma.engagementEvent.create({
        data: {
          messageSendId: msgId,
          eventType: 'SENT',
          metadataJson: sentDetails
        }
      });

      return { success: true, messageId: sentEvent.id };

    } catch (error: any) {
      const errMsg = (error.message || '').toLowerCase();
      const isLimitError =
        error.statusCode === 429 ||
        errMsg.includes('limit') ||
        errMsg.includes('451') ||
        errMsg.includes('4.9.5') ||
        errMsg.includes('too many messages') ||
        errMsg.includes('try later') ||
        errMsg.includes('quota');

      if (isLimitError && options.channel === 'EMAIL' && Date.now() >= emailCooldownUntil) {
        emailCooldownUntil = getNextHourTimestamp();
        console.warn(`[MessagingGateway] SMTP rate limit hit. Pausing EMAIL sending until ${new Date(emailCooldownUntil).toLocaleTimeString()}`);
      }
      
      if (!isLimitError) {
        console.error(`[MessagingGateway] Failed to send ${options.channel}:`, error);
      }

      const finalStatus = isLimitError ? 'PENDING' : 'FAILED';

      if (msgId) {
        await prisma.messageSend.update({
          where: { id: msgId },
          data: {
            status: finalStatus,
            providerMessageId: isLimitError ? undefined : `fail-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            failureReason: error.message || 'Failed to dispatch',
            sentAt: null
          }
        });

        const newEventType = isLimitError ? 'LIMIT_REACHED' : 'FAILED';
        let shouldCreateEvent = true;

        if (newEventType === 'LIMIT_REACHED') {
          const existingEvent = await prisma.engagementEvent.findFirst({
            where: { messageSendId: msgId, eventType: 'LIMIT_REACHED' }
          });
          if (existingEvent) {
            shouldCreateEvent = false;
          }
        }

        if (shouldCreateEvent) {
          await prisma.engagementEvent.create({
            data: {
              messageSendId: msgId,
              eventType: newEventType,
              metadataJson: { error: error.message || 'Failed to dispatch' }
            }
          });
        }
      }

      if (isLimitError) {
        return { success: false, limitReached: true, error };
      }

      return { success: false, error };
    }
  }
};
