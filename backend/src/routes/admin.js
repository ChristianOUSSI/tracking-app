import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { AdminStoreError } from '../admin/adminStore.js';
import {
  ATTACHMENT_BUCKET,
  ATTACHMENT_DIRECTORY,
  createSignedAttachmentUrl,
  sendAttachmentFile,
} from '../admin/attachmentFiles.js';
import { SHIPMENT_STATUSES } from '../models/Shipment.js';
import { listAllCarriers, setCarrierEnabled } from '../carriers/registry.js';
import { applyShipmentOverride, getEventsForShipment, getShipment, listShipments } from '../data/store.js';
import { createTrackingEvent } from '../models/TrackingEvent.js';

const SESSION_COOKIE = 'atlas_admin_session';
const SESSION_DURATION_MS = 30 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_ATTEMPT_LIMIT = 5;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ACCEPTED_MEDIA_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

const uploadAttachment = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0 },
  fileFilter(_req, file, callback) {
    if (!ACCEPTED_MEDIA_TYPES.has(file.mimetype)) {
      const error = new Error('Ajoutez un fichier PDF, JPEG, PNG ou WebP.');
      error.status = 415;
      callback(error);
      return;
    }
    callback(null, true);
  },
});

function handleAttachmentUpload(req, res, next) {
  uploadAttachment.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return responseError(res, 413, 'ATTACHMENT_TOO_LARGE', 'La pièce jointe dépasse la limite de 10 Mo.');
    }
    if (error.status === 415) {
      return responseError(res, 415, 'ATTACHMENT_TYPE_NOT_ALLOWED', error.message);
    }
    if (error instanceof multer.MulterError) {
      return responseError(res, 400, 'ATTACHMENT_UPLOAD_INVALID', 'Le formulaire de pièce jointe est invalide.');
    }
    next(error);
  });
}

function detectMediaType(buffer) {
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) return 'image/webp';
  return null;
}

function safeOriginalName(originalName) {
  const leafName = basename(String(originalName || '').replace(/\\/g, '/'))
  const safeName = [...leafName]
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    .slice(0, 140);
  return safeName || 'shipment-document';
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function getCookie(req, cookieName) {
  const cookies = req.headers.cookie || '';
  for (const part of cookies.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === cookieName) {
      return part.slice(separator + 1).trim();
    }
  }
  return '';
}

function sameOrigin(req, allowedOrigins) {
  const origin = req.get('origin');
  return Boolean(origin && allowedOrigins.includes(origin));
}

function validToken(received, expected) {
  if (typeof received !== 'string' || typeof expected !== 'string') return false;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

function signSession(session, secret) {
  const payload = Buffer.from(JSON.stringify(session)).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function readSignedSession(token, secret) {
  const [payload, signature, extra] = String(token || '').split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const expected = createHmac('sha256', secret).update(payload).digest();
  let received;
  try {
    received = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof session.userId === 'string' &&
      typeof session.csrfToken === 'string' &&
      Number.isFinite(session.expiresAt) &&
      session.expiresAt > Date.now()
      ? session
      : null;
  } catch {
    return null;
  }
}

function responseError(res, status, code, message) {
  return res.status(status).json({ error: code, message });
}

export function createAdminRouter({
  adminStore,
  allowedOrigins,
  secureCookies = false,
  attachmentDirectory = ATTACHMENT_DIRECTORY,
  sessionSecret = '',
  supabaseClient = null,
}) {
  const router = Router();
  const sessions = new Map();
  const loginAttempts = new Map();
  const originAllowlist = allowedOrigins.filter((origin) => origin && origin !== '*');

  router.get('/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ configured: adminStore.isEnabled() });
  });

  function requireOrigin(req, res, next) {
    if (!sameOrigin(req, originAllowlist)) {
      return responseError(res, 403, 'ORIGIN_NOT_ALLOWED', 'Cette origine n’est pas autorisée.');
    }
    next();
  }

  function requireSession(req, res, next) {
    const token = getCookie(req, SESSION_COOKIE);
    const session = sessionSecret ? readSignedSession(token, sessionSecret) : sessions.get(token);
    if (!session) {
      if (token) sessions.delete(token);
      return responseError(res, 401, 'ADMIN_AUTH_REQUIRED', 'Connectez-vous pour accéder au panneau admin.');
    }

    const user = adminStore.getUser(session.userId);
    if (!user) {
      sessions.delete(token);
      return responseError(res, 401, 'ADMIN_AUTH_REQUIRED', 'Cette session admin n’est plus active.');
    }
    req.adminSession = { ...session, token, user };
    next();
  }

  function requireRole(...roles) {
    return (req, res, next) => {
      if (!roles.includes(req.adminSession.user.role)) {
        return responseError(res, 403, 'ADMIN_ROLE_REQUIRED', 'Votre rôle ne permet pas cette action.');
      }
      next();
    };
  }

  function requireCsrf(req, res, next) {
    if (!validToken(req.get('x-csrf-token'), req.adminSession.csrfToken)) {
      return responseError(res, 403, 'CSRF_CHECK_FAILED', 'La vérification de sécurité a échoué.');
    }
    next();
  }

  router.post('/login', requireOrigin, asyncRoute(async (req, res) => {
    if (!adminStore.isEnabled()) {
      return responseError(res, 503, 'ADMIN_NOT_CONFIGURED', 'Configurez ADMIN_USERNAME et ADMIN_PASSWORD sur le serveur.');
    }

    const address = req.ip;
    const attempt = loginAttempts.get(address);
    const now = Date.now();
    if (attempt && attempt.blockedUntil > now) {
      return responseError(res, 429, 'LOGIN_RATE_LIMITED', 'Trop de tentatives. Réessayez dans quelques minutes.');
    }
    if (attempt && now - attempt.windowStartedAt > LOGIN_WINDOW_MS) {
      loginAttempts.delete(address);
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = await adminStore.authenticate(username, password);
    if (!user) {
      const current = loginAttempts.get(address);
      const nextAttempt = current && now - current.windowStartedAt <= LOGIN_WINDOW_MS
        ? { ...current, count: current.count + 1 }
        : { count: 1, windowStartedAt: now, blockedUntil: 0 };
      if (nextAttempt.count >= LOGIN_ATTEMPT_LIMIT) nextAttempt.blockedUntil = now + LOGIN_WINDOW_MS;
      loginAttempts.set(address, nextAttempt);
      await adminStore.recordAudit({
        action: 'admin_login_failed',
        target: username.slice(0, 48),
      });
      return responseError(res, 401, 'ADMIN_LOGIN_FAILED', 'Identifiants admin invalides.');
    }

    loginAttempts.delete(address);
    let token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    await adminStore.recordAudit({
      actorId: user.id,
      action: 'admin_login',
      target: user.username,
    });
    const sessionData = {
      userId: user.id,
      csrfToken,
      expiresAt: now + SESSION_DURATION_MS,
    };
    if (sessionSecret) {
      token = signSession(sessionData, sessionSecret);
    } else {
      sessions.set(token, sessionData);
    }
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${SESSION_DURATION_MS / 1000}${secureCookies ? '; Secure' : ''}`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user, csrfToken, expiresIn: SESSION_DURATION_MS / 1000 });
  }));

  router.get('/session', requireSession, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      user: req.adminSession.user,
      csrfToken: req.adminSession.csrfToken,
      expiresIn: Math.floor((req.adminSession.expiresAt - Date.now()) / 1000),
    });
  });

  router.post('/logout', requireOrigin, requireSession, requireCsrf, asyncRoute(async (req, res) => {
    await adminStore.recordAudit({
      actorId: req.adminSession.user.id,
      action: 'admin_logout',
      target: req.adminSession.user.username,
    });
    if (!sessionSecret) sessions.delete(req.adminSession.token);
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0${secureCookies ? '; Secure' : ''}`,
    );
    res.status(204).end();
  }));

  router.get('/overview', requireSession, requireRole('admin', 'operator', 'viewer'), (req, res) => {
    const shipments = listShipments().map((shipment) => ({
      ...shipment,
      currentPosition: adminStore.getShipmentLocation(shipment.trackingNumber),
      trackingMetadata: adminStore.getShipmentTrackingMetadata(shipment.trackingNumber),
    }));
    const users = adminStore.listUsers();
    const carriers = listAllCarriers().map((carrier) => ({
      ...carrier,
      enabled: adminStore.isCarrierEnabled(carrier.code),
      mode: carrier.code === 'demo' ? 'demo' : 'adapter',
    }));
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      metrics: {
        shipments: shipments.length,
        delivered: shipments.filter((shipment) => shipment.currentStatus === 'DELIVERED').length,
        attention: shipments.filter((shipment) => ['EXCEPTION', 'RETURNED'].includes(shipment.currentStatus)).length,
        carriers: carriers.filter((carrier) => carrier.enabled).length,
        users: users.filter((user) => !user.disabled).length,
      },
      shipments,
      carriers,
      recentAudit: ['admin', 'operator'].includes(req.adminSession.user.role)
        ? adminStore.listAudit(8)
        : [],
      userRole: req.adminSession.user.role,
    });
  });

  router.get('/users', requireSession, requireRole('admin'), (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ users: adminStore.listUsers() });
  });

  router.get('/settings', requireSession, requireRole('admin', 'operator'), (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ settings: adminStore.getSettings() });
  });

  router.patch('/settings', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    try {
      const settings = await adminStore.updateSettings(req.body, req.adminSession.user.id);
      res.json({ settings });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 400, 'ADMIN_SETTINGS_INVALID', error.message);
    }
  }));

  router.post('/users', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    try {
      const user = await adminStore.createUser(req.body, req.adminSession.user.id);
      res.status(201).json({ user });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 400, 'ADMIN_USER_INVALID', error.message);
    }
  }));

  router.patch('/carriers/:code', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    const carrier = listAllCarriers().find((item) => item.code === req.params.code);
    if (!carrier) return responseError(res, 404, 'CARRIER_NOT_FOUND', 'Ce connecteur transporteur est introuvable.');
    if (typeof req.body?.enabled !== 'boolean') {
      return responseError(res, 400, 'CARRIER_STATE_INVALID', 'L’état du connecteur doit être activé ou désactivé.');
    }
    await adminStore.setCarrierEnabled(carrier.code, req.body.enabled, req.adminSession.user.id);
    setCarrierEnabled(carrier.code, req.body.enabled);
    res.json({ carrier: { ...carrier, enabled: req.body.enabled } });
  }));

  router.patch('/users/:id', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    try {
      const user = await adminStore.updateUser(req.params.id, req.body, req.adminSession.user.id);
      res.json({ user });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 400, 'ADMIN_USER_INVALID', error.message);
    }
  }));

  router.patch('/shipments/:number', requireOrigin, requireSession, requireRole('admin', 'operator'), requireCsrf, asyncRoute(async (req, res) => {
    const number = req.params.number.trim().toUpperCase();
    const status = req.body?.status;
    if (!SHIPMENT_STATUSES.includes(status)) {
      return responseError(res, 400, 'SHIPMENT_STATUS_INVALID', 'Ce statut de colis est invalide.');
    }
    if (!getShipment(number)) {
      return responseError(res, 404, 'SHIPMENT_NOT_FOUND', 'Ce colis de démonstration est introuvable.');
    }
    const statusDescription = typeof req.body?.statusDescription === 'string' && req.body.statusDescription.trim()
      ? req.body.statusDescription.trim().slice(0, 160)
      : `Statut défini depuis le panneau admin : ${status}`;
    const shipmentEvents = getEventsForShipment(number);
    const latestEventTime = Date.parse(shipmentEvents[shipmentEvents.length - 1]?.timestamp);
    const eventTimestamp = new Date(Math.max(
      Date.now(),
      Number.isFinite(latestEventTime) ? latestEventTime + 1 : 0,
    )).toISOString();
    const override = {
      currentStatus: status,
      events: [
        ...shipmentEvents,
        createTrackingEvent({
          shipmentId: number,
          timestamp: eventTimestamp,
          location: null,
          statusDescription,
          status,
        }),
      ],
    };
    await adminStore.setShipmentOverride(number, override, req.adminSession.user.id);
    const updated = applyShipmentOverride(number, override);
    res.json({ shipment: updated });
  }));

  router.patch('/shipments/:number/location', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    const number = req.params.number.trim().toUpperCase();
    if (!getShipment(number)) {
      return responseError(res, 404, 'SHIPMENT_NOT_FOUND', 'Ce colis de démonstration est introuvable.');
    }
    try {
      const position = await adminStore.setShipmentLocation(number, req.body, req.adminSession.user.id);
      res.json({ position });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 400, 'SHIPMENT_POSITION_INVALID', error.message);
    }
  }));

  router.patch('/shipments/:number/tracking-info', requireOrigin, requireSession, requireRole('admin', 'operator'), requireCsrf, asyncRoute(async (req, res) => {
    const number = req.params.number.trim().toUpperCase();
    if (!getShipment(number)) {
      return responseError(res, 404, 'SHIPMENT_NOT_FOUND', 'Ce colis de démonstration est introuvable.');
    }
    try {
      const trackingMetadata = await adminStore.setShipmentTrackingMetadata(
        number,
        req.body,
        req.adminSession.user.id,
      );
      res.json({ trackingMetadata });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 400, 'SHIPMENT_TRACKING_INFO_INVALID', error.message);
    }
  }));

  router.get('/shipments/:number/attachments', requireSession, requireRole('admin', 'operator'), (req, res) => {
    const number = req.params.number.trim().toUpperCase();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      attachments: adminStore.listShipmentAttachments(number).map((attachment) => ({
        ...attachment,
        downloadUrl: `/api/admin/attachments/${encodeURIComponent(attachment.id)}`,
      })),
    });
  });

  router.post('/shipments/:number/attachments', requireOrigin, requireSession, requireRole('admin'), requireCsrf, handleAttachmentUpload, asyncRoute(async (req, res) => {
    const number = req.params.number.trim().toUpperCase();
    if (!getShipment(number)) {
      return responseError(res, 404, 'SHIPMENT_NOT_FOUND', 'Ce colis de démonstration est introuvable.');
    }
    if (!req.file) return responseError(res, 400, 'ATTACHMENT_REQUIRED', 'Choisissez un fichier à joindre.');
    const mediaType = detectMediaType(req.file.buffer);
    if (!mediaType || mediaType !== req.file.mimetype) {
      return responseError(res, 415, 'ATTACHMENT_CONTENT_INVALID', 'Le contenu du fichier ne correspond pas à son type annoncé.');
    }

    const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mediaType];
    const id = randomUUID();
    const attachment = {
      id,
      trackingNumber: number,
      fileName: safeOriginalName(req.file.originalname),
      storedName: `${id}.${extension}`,
      mediaType,
      size: req.file.size,
      isPublic: false,
      uploadedAt: new Date().toISOString(),
    };
    const filePath = join(attachmentDirectory, attachment.storedName);
    await mkdir(attachmentDirectory, { recursive: true });
    await writeFile(filePath, req.file.buffer, { flag: 'wx', mode: 0o600 });
    try {
      await adminStore.addShipmentAttachment(attachment, req.adminSession.user.id);
    } catch (error) {
      try {
        await unlink(filePath);
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Could not save attachment metadata or clean up its file.');
      }
      throw error;
    }
    res.status(201).json({
      attachment: {
        ...attachment,
        downloadUrl: `/api/admin/attachments/${encodeURIComponent(attachment.id)}`,
      },
    });
  }));

  router.post('/shipments/:number/attachments/upload-url', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    if (!supabaseClient) {
      return responseError(res, 503, 'ATTACHMENT_STORAGE_UNAVAILABLE', 'Le stockage sécurisé des documents n’est pas configuré.');
    }
    const number = req.params.number.trim().toUpperCase();
    if (!getShipment(number)) {
      return responseError(res, 404, 'SHIPMENT_NOT_FOUND', 'Ce colis de démonstration est introuvable.');
    }
    const mediaType = req.body?.mediaType;
    const fileName = safeOriginalName(req.body?.fileName);
    const size = Number(req.body?.size);
    const extension = {
      'application/pdf': 'pdf',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    }[mediaType];
    if (!extension || !fileName || !Number.isSafeInteger(size) || size < 1 || size > MAX_ATTACHMENT_BYTES) {
      return responseError(res, 400, 'ATTACHMENT_METADATA_INVALID', 'Le nom, le type ou la taille du document est invalide.');
    }
    const id = randomUUID();
    const storedName = `${id}.${extension}`;
    const { data, error } = await supabaseClient.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUploadUrl(storedName, { upsert: false });
    if (error) throw new Error(`Impossible de préparer le stockage du document: ${error.message}`);
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      upload: {
        id,
        storedName,
        token: data.token,
        signedUrl: data.signedUrl,
        fileName,
        mediaType,
        size,
      },
    });
  }));

  router.post('/shipments/:number/attachments/complete', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    if (!supabaseClient) {
      return responseError(res, 503, 'ATTACHMENT_STORAGE_UNAVAILABLE', 'Le stockage sécurisé des documents n’est pas configuré.');
    }
    const number = req.params.number.trim().toUpperCase();
    if (!getShipment(number)) {
      return responseError(res, 404, 'SHIPMENT_NOT_FOUND', 'Ce colis de démonstration est introuvable.');
    }
    const { id, storedName, fileName, mediaType, size } = req.body || {};
    const safeName = safeOriginalName(fileName);
    const expectedExtension = {
      'application/pdf': 'pdf',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    }[mediaType];
    if (
      typeof id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
      storedName !== `${id}.${expectedExtension}` ||
      !safeName ||
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > MAX_ATTACHMENT_BYTES
    ) {
      return responseError(res, 400, 'ATTACHMENT_METADATA_INVALID', 'Les informations du document sont invalides.');
    }
    const { data: objects, error: listError } = await supabaseClient.storage
      .from(ATTACHMENT_BUCKET)
      .list('', { search: id });
    if (listError) throw new Error(`Impossible de vérifier le document stocké: ${listError.message}`);
    const storedObject = objects?.find((object) => object.name === storedName);
    if (!storedObject || Number(storedObject.metadata?.size) !== size) {
      return responseError(res, 400, 'ATTACHMENT_UPLOAD_INCOMPLETE', 'Le document n’a pas été entièrement téléversé.');
    }
    const { data: blob, error: downloadError } = await supabaseClient.storage
      .from(ATTACHMENT_BUCKET)
      .download(storedName);
    if (downloadError) throw new Error(`Impossible de valider le document stocké: ${downloadError.message}`);
    const bytes = Buffer.from(await blob.arrayBuffer());
    const detectedType = detectMediaType(bytes);
    if (bytes.length !== size || detectedType !== mediaType) {
      await supabaseClient.storage.from(ATTACHMENT_BUCKET).remove([storedName]);
      return responseError(res, 415, 'ATTACHMENT_CONTENT_INVALID', 'Le contenu du fichier ne correspond pas à son type annoncé.');
    }
    const attachment = {
      id,
      trackingNumber: number,
      fileName: safeName,
      storedName,
      mediaType,
      size,
      isPublic: false,
      uploadedAt: new Date().toISOString(),
    };
    await adminStore.addShipmentAttachment(attachment, req.adminSession.user.id);
    res.status(201).json({
      attachment: {
        ...attachment,
        downloadUrl: `/api/admin/attachments/${encodeURIComponent(attachment.id)}`,
      },
    });
  }));

  router.get('/attachments/:id', requireSession, requireRole('admin', 'operator'), asyncRoute(async (req, res, next) => {
    const attachment = adminStore.getAttachment(req.params.id);
    if (!attachment) return responseError(res, 404, 'ATTACHMENT_NOT_FOUND', 'Cette pièce jointe est introuvable.');
    if (supabaseClient) {
      const signedUrl = await createSignedAttachmentUrl(supabaseClient, attachment, { download: true });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.redirect(302, signedUrl);
    }
    sendAttachmentFile(res, next, attachment, { directory: attachmentDirectory });
  }));

  router.patch('/attachments/:id', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    if (typeof req.body?.isPublic !== 'boolean') {
      return responseError(res, 400, 'ATTACHMENT_VISIBILITY_INVALID', 'La visibilité du document est invalide.');
    }
    try {
      const attachment = await adminStore.setAttachmentVisibility(
        req.params.id,
        req.body?.isPublic,
        req.adminSession.user.id,
      );
      res.json({ attachment });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 404, 'ATTACHMENT_NOT_FOUND', error.message);
    }
  }));

  router.delete('/attachments/:id', requireOrigin, requireSession, requireRole('admin'), requireCsrf, asyncRoute(async (req, res) => {
    let attachment;
    try {
      attachment = await adminStore.removeAttachment(req.params.id, req.adminSession.user.id);
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      return responseError(res, 404, 'ATTACHMENT_NOT_FOUND', error.message);
    }
    if (supabaseClient) {
      const { error } = await supabaseClient.storage.from(ATTACHMENT_BUCKET).remove([attachment.storedName]);
      if (error) throw new Error(`Impossible de supprimer le document stocké: ${error.message}`);
    } else {
      await unlink(join(attachmentDirectory, attachment.storedName));
    }
    res.status(204).end();
  }));

  router.get('/conversations', requireSession, requireRole('admin', 'operator'), (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ conversations: adminStore.listConversations() });
  });

  router.get('/conversations/:id', requireSession, requireRole('admin', 'operator'), asyncRoute(async (req, res) => {
    const conversation = await adminStore.markConversationRead(req.params.id);
    if (!conversation) return responseError(res, 404, 'SUPPORT_CONVERSATION_NOT_FOUND', 'Conversation introuvable.');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ conversation });
  }));

  router.post('/conversations/:id/messages', requireOrigin, requireSession, requireRole('admin', 'operator'), requireCsrf, asyncRoute(async (req, res) => {
    try {
      const message = await adminStore.addConversationMessage(req.params.id, {
        sender: 'admin',
        text: req.body?.text,
        actorId: req.adminSession.user.id,
        actorName: req.adminSession.user.username,
      });
      res.status(201).json({ message });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 400, 'SUPPORT_MESSAGE_INVALID', error.message);
    }
  }));

  router.patch('/conversations/:id', requireOrigin, requireSession, requireRole('admin', 'operator'), requireCsrf, asyncRoute(async (req, res) => {
    try {
      const conversation = await adminStore.setConversationStatus(
        req.params.id,
        req.body?.status,
        req.adminSession.user.id,
      );
      res.json({ conversation });
    } catch (error) {
      if (!(error instanceof AdminStoreError)) throw error;
      responseError(res, 400, 'SUPPORT_CONVERSATION_INVALID', error.message);
    }
  }));

  router.get('/audit', requireSession, requireRole('admin', 'operator'), (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ entries: adminStore.listAudit(100) });
  });

  router.use((_req, res) => {
    responseError(res, 404, 'ADMIN_ROUTE_NOT_FOUND', 'Action admin inconnue.');
  });

  return router;
}
