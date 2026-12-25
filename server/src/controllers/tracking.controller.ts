import { Request, Response } from 'express';
import { EmailTrackingService } from '../services/email-tracking.service';

const emailTrackingService = new EmailTrackingService();

// A 1x1 transparent PNG buffer
const trackingPixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==',
  'base64'
);

export const trackEmailOpen = async (req: Request, res: Response) => {
  try {
    const { messageId } = req.params;
    const userAgent = Array.isArray(req.headers['user-agent'])
      ? req.headers['user-agent'][0]
      : (req.headers['user-agent'] || '');
    const ip = req.ip || req.socket.remoteAddress || '';
    
    // Asynchronously process the open event so we don't block serving the image
    emailTrackingService.processProviderWebhook(
      messageId as string,
      'OPENED',
      { source: 'custom_pixel' },
      { userAgent, ip }
    )
      .catch(err => console.error('[Tracking Pixel] Error processing open event:', err));

  } catch (error) {
    console.error('[Tracking Pixel] Error:', error);
  } finally {
    // Always return the 1x1 image so the email client is happy
    res.set({
      'Content-Type': 'image/png',
      'Content-Length': trackingPixel.length.toString(),
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.end(trackingPixel);
  }
};

export const trackLinkClick = async (req: Request, res: Response) => {
  try {
    const trackingId = req.params.trackingId as string;
    const reqInfo = {
      ip: req.ip || (req.socket.remoteAddress as string),
      device: Array.isArray(req.headers['user-agent']) ? req.headers['user-agent'][0] : req.headers['user-agent'],
      browser: Array.isArray(req.headers['user-agent']) ? req.headers['user-agent'][0] : req.headers['user-agent'],
      country: 'Unknown' // Ideally from geo-ip lookup
    };

    const originalUrl = await emailTrackingService.trackLinkClick(trackingId, reqInfo);

    if (originalUrl) {
      return res.redirect(302, originalUrl);
    } else {
      // If tracking ID not found, just redirect to home or a safe fallback
      return res.redirect(302, process.env.FRONTEND_URL || 'http://localhost:5173');
    }
  } catch (error) {
    console.error('[Tracking Link] Error:', error);
    return res.redirect(302, process.env.FRONTEND_URL || 'http://localhost:5173');
  }
};

