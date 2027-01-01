import cron from 'node-cron';
import fs from 'fs';
import path from 'path';
import prisma from '../models/prismaClient';
import { checkIMAPReplies } from './imap.service';
import { messagingGateway } from './messagingGateway.service';
import { getEmailPriorityRank, isValidEmail } from '../controllers/campaign.controller';

const BATCH_LIMIT = 50; // Max leads processed per minute per campaign

export const getEngineState = async (): Promise<boolean> => {
  const latestLog = await prisma.activityLog.findFirst({
    where: {
      action: { in: ['ENGINE_STARTED', 'ENGINE_STOPPED'] },
    },
    orderBy: { createdAt: 'desc' },
  });
  return latestLog ? latestLog.action === 'ENGINE_STARTED' : true;
};

export const toggleEngine = async (state: boolean): Promise<boolean> => {
  return state;
};

let isProcessingCampaigns = false;

export const startCampaignRunner = () => {
  // Run IMAP checker every 1 minute
  cron.schedule('*/1 * * * *', async () => {
    if (!(await getEngineState())) return;
    await checkIMAPReplies();
  });

  // Run campaign processor every 5 minutes
  cron.schedule('*/5 * * * *', async () => {
    if (!(await getEngineState()) || isProcessingCampaigns) {
      return;
    }
    isProcessingCampaigns = true;

    try {

      const activeCampaigns = await prisma.campaign.findMany({
        where: { status: 'ACTIVE' },
        include: {
          leads: true,
          emailTemplate: true,
          whatsappTemplate: true,
          smsTemplate: true,
          runs: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        }
      });

      if (activeCampaigns.length === 0) {
        return;
      }

      const integrationSettings = await prisma.integrationSetting.findMany();


      for (const campaign of activeCampaigns) {
        // Send 1st copy to owner's email if configured and not yet sent (atomic claim to prevent duplicates)
        if (campaign.testFirstEmail && !campaign.testFirstEmailSent && campaign.type === 'EMAIL' && campaign.emailTemplate) {
          const claimed = await prisma.campaign.updateMany({
            where: { id: campaign.id, testFirstEmailSent: false },
            data: { testFirstEmailSent: true },
          });
          if (claimed.count > 0) {
            try {
              const { sendEmail } = require('../utils/email');
              const { getEmailSenderId } = require('../controllers/settings.controller');
              const sender = await getEmailSenderId();
              const attachments = Array.isArray((campaign.emailTemplate.designJson as any)?.attachments)
                ? (campaign.emailTemplate.designJson as any).attachments
                : undefined;
              await sendEmail({
                from: `"Deepmind Infotech" <${sender}>`,
                to: campaign.testFirstEmail,
                subject: campaign.emailTemplate.subject || campaign.name,
                html: campaign.emailTemplate.content,
                attachments,
                messageId: `first-copy-${campaign.id}-${Date.now()}@algoconnect.local`,
              });
              console.log(`[CampaignRunner] Sent 1st copy of Campaign #${campaign.id} to ${campaign.testFirstEmail}`);
            } catch (err) {
              console.error(`[CampaignRunner] Failed to send 1st copy to ${campaign.testFirstEmail}:`, err);
            }
          }
        }
        const channels = campaign.channels as string[] || [];
        if (channels.length === 0) continue;

        // Priority Sort Leads: 1) Valid @gmail.com, 2) Other valid emails, 3) Invalid/empty emails last
        campaign.leads.sort((a, b) => {
          const emailA = a.email || a.scrapedEmail;
          const emailB = b.email || b.scrapedEmail;
          const rankA = getEmailPriorityRank(emailA);
          const rankB = getEmailPriorityRank(emailB);
          if (rankA !== rankB) return rankA - rankB;
          return (emailA || '').toLowerCase().localeCompare((emailB || '').toLowerCase());
        });

        let processedCount = 0;
        let limitReached = false;

        for (const lead of campaign.leads) {
          if (processedCount >= BATCH_LIMIT || limitReached) break;

          // Global suppression check
          if (lead.consentStatus === 'OPT_OUT') {
            continue;
          }

          // Check each channel
          for (const channel of channels) {
            // If the integration for this channel is disabled, skip processing it (leave it QUEUED/PENDING)
            const setting = integrationSettings.find(s => s.type === channel);
            if (setting && !setting.isActive) {
              continue;
            }

            // Check if already sent in this campaign
            const existingSend = await prisma.messageSend.findFirst({
              where: {
                campaignId: campaign.id, campaignRunId: campaign.runs?.[0]?.id || undefined,
                leadId: lead.id,
                channel: channel,
              },
              orderBy: { createdAt: 'desc' }
            });

            if (existingSend && existingSend.status !== 'PENDING' && existingSend.status !== 'QUEUED') {
              continue; // Already processed this channel for this lead
            }

            // Check Consent for this channel
            const consent = await prisma.consent.findFirst({
              where: { leadId: lead.id, channel }
            });

            if (consent && consent.status === 'OPT_OUT') {
              // Log that it was skipped due to consent
              const msg = await prisma.messageSend.create({
                data: {
                  campaignId: campaign.id, campaignRunId: campaign.runs?.[0]?.id || undefined,
                  leadId: lead.id,
                  channel: channel,
                  subject: 'Skipped - Opt Out',
                  status: 'FAILED',
                  providerMessageId: `skip-optout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  failureReason: 'Skipped - Opt Out'
                }
              });
              await prisma.engagementEvent.create({
                data: {
                  messageSendId: msg.id,
                  eventType: 'FAILED',
                  metadataJson: { error: 'SKIPPED_OPT_OUT' },
                }
              });
              continue;
            }

            // Resolve Template
            let template = null;
            let recipient = '';

            if (channel === 'EMAIL') {
              template = campaign.emailTemplate;
              recipient = lead.email || lead.scrapedEmail || '';

              // Email validation check
              if (!isValidEmail(recipient)) {
                if (existingSend) {
                  await prisma.messageSend.update({
                    where: { id: existingSend.id },
                    data: { 
                      status: 'BOUNCED',
                      failureReason: 'Hard Bounce - Invalid or Empty Email'
                    }
                  });
                  await prisma.engagementEvent.create({
                    data: {
                      messageSendId: existingSend.id,
                      eventType: 'BOUNCED',
                      metadataJson: { error: 'INVALID_OR_EMPTY_EMAIL', recipient },
                    }
                  });
                } else {
                  const msg = await prisma.messageSend.create({
                    data: {
                      campaignId: campaign.id, campaignRunId: campaign.runs?.[0]?.id || undefined,
                      leadId: lead.id,
                      channel: channel,
                      subject: 'Bounced - Invalid or Empty Email',
                      status: 'BOUNCED',
                      providerMessageId: `bounce-invalid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                      failureReason: 'Hard Bounce - Invalid or Empty Email'
                    }
                  });
                  await prisma.engagementEvent.create({
                    data: {
                      messageSendId: msg.id,
                      eventType: 'BOUNCED',
                      metadataJson: { error: 'INVALID_OR_EMPTY_EMAIL', recipient },
                    }
                  });
                }
                continue;
              }
            } else if (channel === 'WHATSAPP') {
              template = campaign.whatsappTemplate;
              recipient = lead.phone || lead.scrapedPhone || '';
            } else if (channel === 'SMS') {
              template = campaign.smsTemplate;
              recipient = lead.phone || lead.scrapedPhone || '';
            }

            if (!template || !recipient) {
              // Missing template or contact info
              const msg = await prisma.messageSend.create({
                data: {
                  campaignId: campaign.id, campaignRunId: campaign.runs?.[0]?.id || undefined,
                  leadId: lead.id,
                  channel: channel,
                  subject: 'Skipped - Missing Info',
                  status: 'FAILED',
                  providerMessageId: `skip-missing-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  failureReason: 'Skipped - Missing Info'
                }
              });
              await prisma.engagementEvent.create({
                data: {
                  messageSendId: msg.id,
                  eventType: 'FAILED',
                  metadataJson: { error: 'SKIPPED_MISSING_INFO' },
                }
              });
              continue;
            }

            // Parse Merge Tags
            const renderedContent = template.content
              .replace(/{{name}}/g, lead.name || '')
              .replace(/{{contact_name}}/g, lead.contactPerson || lead.name || '')
              .replace(/{{company}}/g, lead.name || '');

            const renderedSubject = (template.subject || '')
              .replace(/{{name}}/g, lead.name || '')
              .replace(/{{company}}/g, lead.name || '');

            let attachments: { filename: string; path: string }[] = [];
            if (template.designJson && typeof template.designJson === 'object' && (template.designJson as any).attachments) {
              attachments = (template.designJson as any).attachments
                .map((att: any) => {
                  // If url is /uploads/123.jpg, we resolve it to the full path
                  const filePath = path.join(process.cwd(), att.url);
                  if (!fs.existsSync(filePath)) {
                    console.warn(`[CampaignRunner] Attachment file not found, skipping: ${filePath}`);
                    return null;
                  }
                  return {
                    filename: att.filename,
                    path: filePath
                  };
                })
                .filter((att: any): att is { filename: string; path: string } => att !== null);
            }

            // Dispatch
            try {
              const sendResult = await messagingGateway.sendMessage({
                campaignId: campaign.id, campaignRunId: campaign.runs?.[0]?.id || undefined,
                leadId: lead.id,
                templateId: template.id,
                channel: channel as any,
                recipient,
                content: renderedContent,
                subject: renderedSubject,
                htmlContent: renderedContent,
                attachments,
                messageSendId: existingSend?.id
              });

              if (sendResult && sendResult.limitReached) {
               
                limitReached = true;
                break; // Break the channel loop, outer loop will also break due to limitReached
              }
            } catch (error: any) {
              console.error(`[CampaignRunner] Unexpected error sending ${channel}:`, error);
            }

              processedCount++;

              // Pacing: add a 30s delay between consecutive email dispatches and 1.5s for WhatsApp to prevent burst/spam flags
              if (channel === 'EMAIL') {
                await new Promise(r => setTimeout(r, 30000));
              } else if (channel === 'WHATSAPP') {
                await new Promise(r => setTimeout(r, 1500));
              }
            }
          }

        // Check for completion
        const pendingCount = await prisma.messageSend.count({
          where: {
            campaignId: campaign.id, campaignRunId: campaign.runs?.[0]?.id || undefined,
            status: { in: ['PENDING', 'QUEUED'] }
          }
        });

        if (pendingCount === 0) {
          const [sentCount, failedCount] = await Promise.all([
            prisma.messageSend.count({
              where: {
                campaignId: campaign.id,
                campaignRunId: campaign.runs?.[0]?.id || undefined,
                status: { in: ['SENT', 'DELIVERED', 'OPENED', 'CLICKED', 'REPLIED'] }
              }
            }),
            prisma.messageSend.count({
              where: {
                campaignId: campaign.id,
                campaignRunId: campaign.runs?.[0]?.id || undefined,
                status: 'FAILED'
              }
            })
          ]);

          if (sentCount === 0 && failedCount > 0) {
            await prisma.campaign.update({
              where: { id: campaign.id },
              data: { status: 'PAUSED' }
            });
            await prisma.activityLog.create({
              data: {
                userId: 1,
                action: 'CAMPAIGN_PAUSED_ERROR',
                details: `Campaign #${campaign.id} (${campaign.name}) auto-paused (${failedCount} failed, 0 sent). Will auto-resume in 1 hour.`
              }
            }).catch(() => {});
            console.log(`[CampaignRunner] Campaign #${campaign.id} (${campaign.name}) paused (${failedCount} failed, 0 sent). Will auto-resume in 1 hour.`);
            setTimeout(async () => {
              try {
                const current = await prisma.campaign.findUnique({ where: { id: campaign.id }, select: { status: true } });
                if (current?.status === 'PAUSED') {
                  await prisma.campaign.update({ where: { id: campaign.id }, data: { status: 'ACTIVE' } });
                  await prisma.activityLog.create({
                    data: {
                      userId: 1,
                      action: 'CAMPAIGN_AUTO_RESUMED',
                      details: `Campaign #${campaign.id} (${campaign.name}) auto-resumed after 1 hour cooldown.`
                    }
                  }).catch(() => {});
                  console.log(`[CampaignRunner] Auto-resumed Campaign #${campaign.id} after 1 hour cooldown.`);
                }
              } catch (e) {
                console.error(`[CampaignRunner] Failed to auto-resume Campaign #${campaign.id}:`, e);
              }
            }, 60 * 60 * 1000);
          } else {
            await prisma.campaign.update({
              where: { id: campaign.id },
              data: { status: 'COMPLETED' }
            });

            await prisma.campaignRun.updateMany({
              where: { campaignId: campaign.id, status: 'PENDING' },
              data: { status: 'COMPLETED' }
            });
            await prisma.activityLog.create({
              data: {
                userId: 1,
                action: 'CAMPAIGN_COMPLETED',
                details: `Campaign #${campaign.id} (${campaign.name}) completed.`
              }
            }).catch(() => {});

            // Auto-activate the next PAUSED campaign in queue if no other campaign is ACTIVE
            const remainingActive = await prisma.campaign.count({ where: { status: 'ACTIVE' } });
            if (remainingActive === 0) {
              const nextPaused = await prisma.campaign.findFirst({
                where: { status: 'PAUSED' },
                orderBy: { updatedAt: 'asc' }
              });
              if (nextPaused) {
                await prisma.campaign.update({
                  where: { id: nextPaused.id },
                  data: { status: 'ACTIVE' }
                });
                await prisma.activityLog.create({
                  data: {
                    userId: 1,
                    action: 'CAMPAIGN_AUTO_STARTED',
                    details: `Campaign #${nextPaused.id} (${nextPaused.name}) auto-started from PAUSED queue after #${campaign.id} completed.`
                  }
                }).catch(() => {});
                console.log(`[CampaignRunner] Auto-activated queued PAUSED campaign #${nextPaused.id} (${nextPaused.name})`);
              }
            }
          }
        }
      }

    } catch (error) {
      console.error('[CampaignRunner] Error running campaign job:', error);
    } finally {
      isProcessingCampaigns = false;
    }
  });

};
