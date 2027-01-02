import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { AdminStoreError } from '../admin/adminStore.js';
import {
  CustomerQuotaError,
  getCustomerQuota,
  getVerifiedCustomer,
  reserveCustomerShipment,
} from '../customer/quota.js';
import { getAdapterByCode, getAdapterForTrackingNumber, listCarriers } from '../carriers/registry.js';
import {
  getShipmentStatusFromEvents,
  listShipments,
} from '../data/store.js';
import {
  ATTACHMENT_DIRECTORY,
  createSignedAttachmentUrl,
  sendAttachmentFile,
} from '../admin/attachmentFiles.js';

const TRACKING_NUMBER_PATTERN = /^[A-Za-z0-9-]{6,40}$/;
const CHAT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SUPPORT_RATE_WINDOW_MS = 60 * 1000;
const SUPPORT_RATE_LIMIT = 12;

function createSupportRateLimiter(limit) {
  const requests = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.socket.remoteAddress || 'unknown';
    const entry = requests.get(key);
    if (!entry || entry.expiresAt <= now) {
      requests.set(key, { count: 1, expiresAt: now + SUPPORT_RATE_WINDOW_MS });
    } else if (entry.count >= limit) {
      res.setHeader('Retry-After', Math.ceil((entry.expiresAt - now) / 1000));
      return res.status(429).json({
        error: 'SUPPORT_RATE_LIMITED',
        message: 'Trop de messages. Réessayez dans quelques instants.',
      });
    } else {
      entry.count += 1;
    }

    if (requests.size > 1000) {
      for (const [address, rate] of requests) {
        if (rate.expiresAt <= now) requests.delete(address);
      }
    }
    next();
  };
}

function readChatToken(req) {
  const authorization = req.get('authorization') || '';
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
  return match && CHAT_TOKEN_PATTERN.test(match[1]) ? match[1] : '';
}

function hashChatToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function createTrackingPayload(trackingNumber, adapter, result, adminStore) {
  const override = adminStore.getShipmentOverride(trackingNumber);
  const metadata = adminStore.getShipmentTrackingMetadata(trackingNumber);
  const settings = adminStore.getSettings();
  const events = override?.events || result.events;
  const shipment = {
    ...result.shipment,
    ...(override ? { currentStatus: override.currentStatus } : {}),
  };
  const latestEvent = [...events]
    .filter((event) => Number.isFinite(Date.parse(event.timestamp)))
    .sort((first, second) => Date.parse(second.timestamp) - Date.parse(first.timestamp))[0];

  return {
    carrier: { code: adapter.code, name: adapter.name },
    shipment: {
      ...shipment,
      currentStatus: getShipmentStatusFromEvents(shipment, events),
      currentPosition: adminStore.getShipmentLocation(trackingNumber) ||
        latestEvent?.location || null,
    },
    trackingMeta: {
      source: metadata.sourceLabel || (adapter.code === 'demo' ? 'Démonstration Atlas' : adapter.name),
      sourceType: metadata.sourceLabel ? 'custom' : adapter.code === 'demo' ? 'demo' : 'carrier',
      verifiedAt: new Date().toISOString(),
      estimatedDelivery: metadata.estimatedDelivery || result.shipment.estimatedDelivery || null,
      freshnessThresholdHours: settings.freshnessThresholdHours,
      alertsEnabled: settings.alertsEnabled,
    },
    events,
    attachments: adminStore.listShipmentAttachments(trackingNumber, true).map((attachment) => ({
      id: attachment.id,
      fileName: attachment.fileName,
      mediaType: attachment.mediaType,
      size: attachment.size,
      url: `/api/track/${encodeURIComponent(trackingNumber)}/attachments/${encodeURIComponent(attachment.id)}`,
    })),
  };
}

export function createTrackingRouter({
  adminStore,
  attachmentDirectory = ATTACHMENT_DIRECTORY,
  supabaseClient = null,
  trackingQuotaEnabled = false,
  freeMonthlyShipmentLimit = 3,
}) {
  const router = Router();
  const limitSupportRequests = createSupportRateLimiter(SUPPORT_RATE_LIMIT);
  const limitSupportReads = createSupportRateLimiter(120);

  router.get('/carriers', (_req, res) => {
    res.json({ carriers: listCarriers() });
  });

  router.get('/demo/shipments', async (_req, res, next) => {
    try {
      const demoAdapter = getAdapterByCode('demo');
      if (!demoAdapter || !listCarriers().some((carrier) => carrier.code === demoAdapter.code)) {
        return res.json({ shipments: [] });
      }

      const shipments = await Promise.all(
        listShipments()
          .filter((shipment) => shipment.carrier === demoAdapter.code)
          .map(async (shipment) => {
            const result = await demoAdapter.track(shipment.trackingNumber);
            return result
              ? createTrackingPayload(shipment.trackingNumber, demoAdapter, result, adminStore)
              : null;
          })
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ shipments: shipments.filter(Boolean) });
    } catch (error) {
      next(error);
    }
  });

  router.get('/config', (_req, res) => {
    const settings = adminStore.getSettings();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      alertsEnabled: settings.alertsEnabled,
      freshnessThresholdHours: settings.freshnessThresholdHours,
      trackingQuotaEnabled,
      freeMonthlyShipmentLimit: trackingQuotaEnabled ? freeMonthlyShipmentLimit : null,
    });
  });

  router.get('/account/usage', async (req, res, next) => {
    if (!trackingQuotaEnabled) {
      return res.status(503).json({
        error: 'TRACKING_QUOTA_UNAVAILABLE',
        message: 'Le quota client n’est pas encore activé.',
      });
    }
    try {
      const customer = await getVerifiedCustomer(req, supabaseClient);
      const quota = await getCustomerQuota(
        supabaseClient,
        customer.id,
        freeMonthlyShipmentLimit,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ quota });
    } catch (error) {
      if (error instanceof CustomerQuotaError) {
        return res.status(error.status).json({ error: error.code, message: error.message });
      }
      next(error);
    }
  });

  router.post('/support/conversations', limitSupportRequests, async (req, res, next) => {
    try {
      if (!adminStore.isEnabled()) {
        return res.status(503).json({
          error: 'SUPPORT_UNAVAILABLE',
          message: 'Le service d’assistance n’est pas encore configuré.',
        });
      }
      const trackingNumber = typeof req.body?.trackingNumber === 'string'
        ? req.body.trackingNumber.trim().toUpperCase()
        : '';
      if (!TRACKING_NUMBER_PATTERN.test(trackingNumber)) {
        return res.status(400).json({ error: 'INVALID_TRACKING_NUMBER', message: 'Le numéro de suivi est invalide.' });
      }
      const adapter = getAdapterForTrackingNumber(trackingNumber);
      if (!adapter || !(await adapter.track(trackingNumber))) {
        return res.status(404).json({ error: 'SHIPMENT_NOT_FOUND', message: 'Aucun colis trouvé pour ce numéro de suivi.' });
      }

      const token = randomBytes(32).toString('base64url');
      const conversation = await adminStore.createConversation({
        id: randomUUID(),
        trackingNumber,
        tokenHash: hashChatToken(token),
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({ conversation, token });
    } catch (error) {
      next(error);
    }
  });

  router.get('/support/conversations/:id', limitSupportReads, (req, res) => {
    const token = readChatToken(req);
    const conversation = token
      ? adminStore.getCustomerConversation(req.params.id, hashChatToken(token))
      : null;
    if (!conversation) {
      return res.status(404).json({ error: 'SUPPORT_CONVERSATION_NOT_FOUND', message: 'Conversation introuvable.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ conversation });
  });

  router.post('/support/conversations/:id/messages', limitSupportRequests, async (req, res, next) => {
    const token = readChatToken(req);
    const conversation = token
      ? adminStore.getCustomerConversation(req.params.id, hashChatToken(token))
      : null;
    if (!conversation) {
      return res.status(404).json({ error: 'SUPPORT_CONVERSATION_NOT_FOUND', message: 'Conversation introuvable.' });
    }
    try {
      const message = await adminStore.addConversationMessage(req.params.id, {
        sender: 'customer',
        text: req.body?.text,
      });
      res.status(201).json({ message });
    } catch (error) {
      if (error instanceof AdminStoreError) {
        return res.status(400).json({ error: 'SUPPORT_MESSAGE_INVALID', message: error.message });
      }
      next(error);
    }
  });

  router.get('/track/:number/attachments/:id', async (req, res, next) => {
    const trackingNumber = req.params.number.trim().toUpperCase();
    const attachment = adminStore.getAttachment(req.params.id);
    if (
      !TRACKING_NUMBER_PATTERN.test(trackingNumber) ||
      !attachment ||
      attachment.trackingNumber !== trackingNumber ||
      !attachment.isPublic
    ) {
      return res.status(404).json({
        error: 'ATTACHMENT_NOT_FOUND',
        message: 'Aucun document public trouvé pour ce colis.',
      });
    }
    if (supabaseClient) {
      try {
        const signedUrl = await createSignedAttachmentUrl(supabaseClient, attachment, { download: false });
        res.setHeader('Cache-Control', 'private, no-store');
        return res.redirect(302, signedUrl);
      } catch (error) {
        return next(error);
      }
    }
    sendAttachmentFile(res, next, attachment, { directory: attachmentDirectory, inline: true });
  });

  router.get('/track/:number', async (req, res, next) => {
    try {
      const customer = trackingQuotaEnabled
        ? await getVerifiedCustomer(req, supabaseClient)
        : null;
      const trackingNumber = req.params.number.trim().toUpperCase();

      if (!TRACKING_NUMBER_PATTERN.test(trackingNumber)) {
        return res.status(400).json({
          error: 'INVALID_TRACKING_NUMBER',
          message: 'Le numéro de suivi est invalide.',
        });
      }

      const adapter = getAdapterForTrackingNumber(trackingNumber);
      if (!adapter) {
        return res.status(404).json({
          error: 'SHIPMENT_NOT_FOUND',
          message: 'Aucun colis trouvé pour ce numéro de suivi.',
        });
      }

      const result = await adapter.track(trackingNumber);
      if (!result) {
        return res.status(404).json({
          error: 'SHIPMENT_NOT_FOUND',
          message: 'Aucun colis trouvé pour ce numéro de suivi.',
        });
      }

      const payload = createTrackingPayload(trackingNumber, adapter, result, adminStore);
      if (customer) {
        const quota = await reserveCustomerShipment(
          supabaseClient,
          customer.id,
          trackingNumber,
          freeMonthlyShipmentLimit,
        );
        if (!quota.allowed) {
          return res.status(429).json({
            error: 'TRACKING_QUOTA_EXCEEDED',
            message: 'Votre quota gratuit de suivis pour ce mois est atteint.',
            quota,
          });
        }
        payload.quota = quota;
      }
      res.json({
        ...payload,
      });
    } catch (error) {
      if (error instanceof CustomerQuotaError) {
        return res.status(error.status).json({ error: error.code, message: error.message });
      }
      next(error);
    }
  });

  return router;
}
