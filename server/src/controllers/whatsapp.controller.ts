import { Request, Response } from 'express';
import prisma from '../models/prismaClient';
import { whatsappService } from '../services/whatsapp.service';

export const getLeadWhatsAppHistory = async (req: Request, res: Response) => {
  try {
    const { leadId } = req.params;
    
    // Fetch all WhatsApp MessageSends for this lead
    const messages = await prisma.messageSend.findMany({
      where: { 
        leadId: Number(leadId),
        channel: 'WHATSAPP'
      },
      include: {
        events: {
          orderBy: { eventTime: 'asc' }
        }
      },
      orderBy: { createdAt: 'asc' }
    });

    res.status(200).json({ success: true, data: messages });
  } catch (error) {
    console.error('Error fetching WhatsApp history:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
};

export const sendWhatsAppMessage = async (req: Request, res: Response) => {
  try {
    const { leadId } = req.params;
    const { message, media } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, error: 'Message cannot be empty' });
    }

    const lead = await prisma.lead.findUnique({
      where: { id: Number(leadId) }
    });

    if (!lead || (!lead.phone && !lead.phone2)) {
      return res.status(404).json({ success: false, error: 'Lead not found or has no phone number' });
    }

    const phoneToSend = lead.phone || lead.phone2 || '';
    
    // Allow sending if either Meta Cloud API is configured & active OR whatsapp-web.js client is connected
    const waSetting = await prisma.integrationSetting.findUnique({
      where: { type: 'WHATSAPP' },
    });
    const hasMetaApi = Boolean(waSetting && waSetting.isActive && waSetting.apiKey && waSetting.host);
    const status = whatsappService.getStatus();
    if (!hasMetaApi && !status.connected) {
      return res.status(503).json({ success: false, error: 'WhatsApp is not connected or configured' });
    }

    // Call service to send
    const response = await whatsappService.sendMessage(phoneToSend, message, media?.path);
    const providerMessageId =
      response?.messages?.[0]?.id ||
      response?.id?._serialized ||
      `wa-out-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const metaStatus = response?.messages?.[0]?.message_status || null;

    // Save to DB
    const messageSend = await prisma.messageSend.create({
      data: {
        leadId: lead.id,
        channel: 'WHATSAPP',
        subject: 'Outgoing WhatsApp Message',
        status: 'SENT',
        sentAt: new Date(),
        providerMessageId,
        ...(metaStatus === 'held_for_quality_assessment'
          ? { failureReason: 'Meta status: held_for_quality_assessment' }
          : {}),
      }
    });

    // Create a dummy event for the text sent, so we can unified render if needed
    // Or we just rely on the MessageSend object for sent messages.
    // In our UI, if eventType is missing, it's a sent message.
    await prisma.engagementEvent.create({
      data: {
        messageSendId: messageSend.id,
        eventType: 'TEXT_SENT',
        metadataJson: { 
          text: message,
          mediaUrl: media?.url || null,
          mediaType: media?.mimetype || null
        }
      }
    });

    res.status(200).json({ success: true, data: messageSend });
  } catch (error: any) {
    console.error('Error sending WhatsApp message:', error);
    res.status(500).json({ success: false, error: error?.message || 'Internal server error' });
  }
};
