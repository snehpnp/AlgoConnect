import { Request, Response } from 'express';
import prisma from '../models/prismaClient';
import { emailTrackingService } from '../services/email-tracking.service';

export const handleEmailWebhook = async (req: Request, res: Response) => {
  try {
    // 1. In a real system, verify the webhook signature here based on ESP (e.g. SendGrid, SES)
    // const signature = req.headers['x-provider-signature'];
    // verifySignature(signature, req.rawBody);

    const events = Array.isArray(req.body) ? req.body : [req.body];

    for (const event of events) {
      // Map ESP specific event structure to our internal eventType
      // This is pseudo-code for a generic ESP. 
      // e.g. SendGrid sends { event: 'delivered', sg_message_id: '...' }
      const providerMessageId = event.provider_message_id || event.sg_message_id || event.MessageId;
      const rawType = (event.event || event.eventType || '').toUpperCase();

      let eventType: any = null;
      if (rawType.includes('DELIVER')) eventType = 'DELIVERED';
      else if (rawType.includes('OPEN')) eventType = 'OPENED';
      else if (rawType.includes('CLICK')) eventType = 'CLICKED';
      else if (rawType.includes('BOUNCE')) eventType = 'BOUNCED';
      else if (rawType.includes('SPAM')) eventType = 'SPAM';
      else if (rawType.includes('UNSUBSCRIBE')) eventType = 'UNSUBSCRIBED';
      else if (rawType.includes('REPLY')) eventType = 'REPLIED';
      else if (rawType.includes('FAIL') || rawType.includes('DROP')) eventType = 'FAILED';

      if (!providerMessageId || !eventType) {
        console.warn('Webhook received unmappable event', event);
        continue; // Skip unrecognized events
      }

      await emailTrackingService.processProviderWebhook(
        providerMessageId,
        eventType,
        event,
        { ip: event.ip, useragent: event.useragent, url: event.url }
      );
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error('Webhook processing error:', error);
    // Don't leak details, return 200 to prevent provider from indefinitely retrying if it's our logic error,
    // OR return 500 if we want them to retry (e.g. DB is temporarily down).
    res.status(500).json({ error: 'Internal Server Error' });
  }
};

export const verifyWhatsAppWebhook = (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || 'algoconnect_wa_verify';

  if (mode === 'subscribe' && token === verifyToken) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
};

export const handleWhatsAppWebhook = async (req: Request, res: Response) => {
  try {
    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
        for (const st of statuses) {
          const wamid: string | undefined = st?.id;
          const rawStatus: string = (st?.status || '').toUpperCase();
          if (!wamid || !rawStatus) continue;

          const existingMsg = await prisma.messageSend.findUnique({
            where: { providerMessageId: wamid },
          });

          const firstError = Array.isArray(st?.errors) && st.errors.length > 0 ? st.errors[0] : null;
          const errorSummary = firstError
            ? `[${firstError.code}] ${firstError.title || firstError.message || 'Delivery failed'}${firstError.error_data?.details ? ` - ${firstError.error_data.details}` : ''}`
            : null;

          console.log(
            `[${new Date().toISOString()}] - [WhatsApp Webhook] ${wamid} -> ${rawStatus}${errorSummary ? ` | ${errorSummary}` : ''}`
          );

          if (!existingMsg) continue;

          let mappedStatus = existingMsg.status;
          let eventType: 'SENT' | 'DELIVERED' | 'OPENED' | 'FAILED' = 'SENT';
          if (rawStatus === 'DELIVERED') {
            mappedStatus = 'DELIVERED';
            eventType = 'DELIVERED';
          } else if (rawStatus === 'READ') {
            mappedStatus = 'OPENED';
            eventType = 'OPENED';
          } else if (rawStatus === 'FAILED') {
            mappedStatus = 'FAILED';
            eventType = 'FAILED';
          }

          await prisma.messageSend.update({
            where: { id: existingMsg.id },
            data: {
              status: mappedStatus,
              ...(errorSummary ? { failureReason: errorSummary } : {}),
            },
          });

          await prisma.engagementEvent.create({
            data: {
              messageSendId: existingMsg.id,
              eventType,
              metadataJson: {
                wamid,
                rawStatus: st.status,
                recipientId: st.recipient_id || null,
                timestamp: st.timestamp || null,
                error: firstError || null,
              },
            },
          });
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('[WhatsApp Webhook] Processing error:', error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
};
