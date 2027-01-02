import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { createAdminStore } from '../src/admin/adminStore.js';

const temporaryDirectories = [];
const origin = 'http://localhost:5173';

async function createTemporaryStore(username = 'rootadmin') {
  const directory = await mkdtemp(join(tmpdir(), 'atlas-admin-'));
  temporaryDirectories.push(directory);
  const store = createAdminStore({
    filePath: join(directory, 'admin-state.json'),
    bootstrapUsername: username,
    bootstrapPassword: 'local-admin-password-2026',
  });
  await store.initialize();
  return { store, directory, filePath: join(directory, 'admin-state.json') };
}

after(async () => {
  await Promise.all(temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })));
});

test('demo fleet and individual tracking endpoints return the same current shipment data', async (context) => {
  const { store } = await createTemporaryStore();
  const server = createApp({ adminStore: store }).listen(0);
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const fleetResponse = await fetch(`${baseUrl}/api/demo/shipments`);
  assert.equal(fleetResponse.status, 200);
  const { shipments } = await fleetResponse.json();
  assert.deepEqual(
    shipments.map(({ shipment }) => shipment.transportMode).sort(),
    ['air', 'rail', 'road', 'sea'],
  );

  for (const sample of shipments) {
    const trackingResponse = await fetch(
      `${baseUrl}/api/track/${encodeURIComponent(sample.shipment.trackingNumber)}`,
    );
    assert.equal(trackingResponse.status, 200);
    const tracking = await trackingResponse.json();
    assert.equal(tracking.carrier.code, sample.carrier.code);
    assert.deepEqual(tracking.shipment, sample.shipment);
    assert.deepEqual(tracking.events, sample.events);
    assert.equal(sample.trackingMeta.sourceType, 'demo');
    assert.equal(sample.shipment.currentStatus, sample.events.at(-1).status);
    assert.deepEqual(sample.shipment.currentPosition, sample.events.at(-1).location);
    assert.ok(sample.events.every((event) => (
      typeof event.statusDescription === 'string' &&
      typeof event.statusDescriptionEn === 'string'
    )));
    assert.ok(Date.parse(sample.trackingMeta.verifiedAt) >= Date.parse(sample.events.at(-1).timestamp));
    assert.ok(Date.parse(sample.events.at(-1).timestamp) <= Date.now());
  }
});

test('verified customer tracking enforces the monthly shipment quota and exposes usage', async (context) => {
  const { store } = await createTemporaryStore();
  const calls = [];
  const supabaseClient = {
    auth: {
      async getUser(token) {
        if (token === 'unverified') {
          return {
            data: { user: { id: 'customer-1', email: 'parcel@example.test' } },
            error: null,
          };
        }
        return {
          data: {
            user: {
              id: 'customer-1',
              email: 'parcel@example.test',
              email_confirmed_at: '2027-01-01T00:00:00.000Z',
            },
          },
          error: null,
        };
      },
    },
    async rpc(name, parameters) {
      calls.push({ name, parameters });
      return {
        data: [{
          allowed: name === 'get_customer_tracking_quota',
          used: 3,
          monthly_limit: 3,
          remaining: 0,
          period: '2027-01',
        }],
        error: null,
      };
    },
  };
  const server = createApp({
    adminStore: store,
    supabaseClient,
    trackingQuotaEnabled: true,
    freeMonthlyShipmentLimit: 3,
  }).listen(0);
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const anonymous = await fetch(`${baseUrl}/api/track/DEMO123456789`);
  assert.equal(anonymous.status, 401);

  const unverified = await fetch(`${baseUrl}/api/track/DEMO123456789`, {
    headers: { Authorization: 'Bearer unverified' },
  });
  assert.equal(unverified.status, 403);

  const overQuota = await fetch(`${baseUrl}/api/track/DEMO123456789`, {
    headers: { Authorization: 'Bearer verified' },
  });
  assert.equal(overQuota.status, 429);
  assert.equal((await overQuota.json()).quota.remaining, 0);

  const usage = await fetch(`${baseUrl}/api/account/usage`, {
    headers: { Authorization: 'Bearer verified' },
  });
  assert.equal(usage.status, 200);
  assert.equal((await usage.json()).quota.used, 3);
  assert.deepEqual(calls.map(({ name }) => name), [
    'reserve_customer_tracking_shipment',
    'get_customer_tracking_quota',
  ]);
});

test('admin store bootstraps securely and enforces the last-admin invariant', async () => {
  const { store, filePath } = await createTemporaryStore();
  assert.equal((await store.authenticate('ROOTADMIN', 'local-admin-password-2026')).role, 'admin');
  assert.equal(await store.authenticate('rootadmin', 'incorrect-password'), null);

  const operator = await store.createUser({
    username: 'operator1',
    password: 'a-different-password-2026',
    role: 'operator',
  }, 'bootstrap');
  assert.equal(operator.role, 'operator');
  await assert.rejects(
    store.updateUser(store.listUsers().find((user) => user.role === 'admin').id, {
      disabled: true,
    }, 'bootstrap'),
    /dernier compte admin actif/,
  );
  await assert.rejects(
    store.createUser({ username: 'bad name', password: 'a-different-password-2026', role: 'viewer' }, 'bootstrap'),
    /nom d’utilisateur/,
  );
  await store.setCarrierEnabled('demo', false, 'bootstrap');
  const persisted = await readFile(filePath, 'utf8');
  assert.equal(persisted.includes('local-admin-password-2026'), false);

  const restored = createAdminStore({ filePath });
  const status = await restored.initialize();
  assert.equal(status.enabled, true);
  assert.equal(restored.isCarrierEnabled('demo'), false);
  assert.equal((await restored.authenticate('rootadmin', 'local-admin-password-2026')).role, 'admin');
});

test('public support chat does not accept conversations before admin setup', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'atlas-support-'));
  temporaryDirectories.push(directory);
  const store = createAdminStore({ filePath: join(directory, 'admin-state.json') });
  await store.initialize();
  const server = createApp({ adminStore: store }).listen(0);
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/support/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackingNumber: 'DEMO123456789' }),
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'SUPPORT_UNAVAILABLE');
  assert.equal(store.listConversations().length, 0);
});

test('admin API enforces origin, CSRF, roles, and audits shipment status edits', async (context) => {
  const { store, directory } = await createTemporaryStore();
  const app = createApp({
    adminStore: store,
    adminAllowedOrigins: [origin],
    attachmentDirectory: join(directory, 'attachments'),
  });
  const server = app.listen(0);
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const blockedLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'rootadmin', password: 'local-admin-password-2026' }),
  });
  assert.equal(blockedLogin.status, 403);

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'rootadmin', password: 'local-admin-password-2026' }),
  });
  assert.equal(login.status, 200);
  const { csrfToken } = await login.json();
  const cookie = login.headers.get('set-cookie').split(';')[0];

  const missingCsrf = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789`, {
    method: 'PATCH',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'DELIVERED' }),
  });
  assert.equal(missingCsrf.status, 403);

  const savedPosition = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789/location`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ latitude: 6.37, longitude: 2.39 }),
  });
  assert.equal(savedPosition.status, 200);
  const publicPosition = await fetch(`${baseUrl}/api/track/DEMO123456789`);
  assert.equal((await publicPosition.json()).shipment.currentPosition.latitude, 6.37);

  const invalidPosition = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789/location`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ latitude: 91, longitude: 2.39 }),
  });
  assert.equal(invalidPosition.status, 400);

  const imageBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r/8AAAAASUVORK5CYII=',
    'base64',
  );
  const invalidForm = new FormData();
  invalidForm.append('file', new Blob(['not an image'], { type: 'image/png' }), 'invalid.png');
  const rejectedUpload = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789/attachments`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'X-CSRF-Token': csrfToken },
    body: invalidForm,
  });
  assert.equal(rejectedUpload.status, 415);

  const uploadForm = new FormData();
  uploadForm.append('file', new Blob([imageBytes], { type: 'image/png' }), 'proof.png');
  const uploaded = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789/attachments`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'X-CSRF-Token': csrfToken },
    body: uploadForm,
  });
  assert.equal(uploaded.status, 201);
  const { attachment } = await uploaded.json();
  assert.equal(attachment.isPublic, false);
  const trackingBeforePublish = await fetch(`${baseUrl}/api/track/DEMO123456789`);
  assert.deepEqual((await trackingBeforePublish.json()).attachments, []);
  const privateFile = await fetch(`${baseUrl}/api/track/DEMO123456789/attachments/${attachment.id}`);
  assert.equal(privateFile.status, 404);

  const published = await fetch(`${baseUrl}/api/admin/attachments/${attachment.id}`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ isPublic: true }),
  });
  assert.equal(published.status, 200);
  const trackingAfterPublish = await fetch(`${baseUrl}/api/track/DEMO123456789`);
  const publicAttachment = (await trackingAfterPublish.json()).attachments[0];
  assert.equal(publicAttachment.fileName, 'proof.png');
  const publicFile = await fetch(`${baseUrl}${publicAttachment.url}`);
  assert.equal(publicFile.status, 200);
  assert.deepEqual(Buffer.from(await publicFile.arrayBuffer()), imageBytes);

  const deletedAttachment = await fetch(`${baseUrl}/api/admin/attachments/${attachment.id}`, {
    method: 'DELETE',
    headers: { Origin: origin, Cookie: cookie, 'X-CSRF-Token': csrfToken },
  });
  assert.equal(deletedAttachment.status, 204);

  const createdConversation = await fetch(`${baseUrl}/api/support/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackingNumber: 'DEMO123456789' }),
  });
  assert.equal(createdConversation.status, 201);
  const { conversation, token: chatToken } = await createdConversation.json();
  assert.equal(conversation.trackingNumber, 'DEMO123456789');
  assert.equal(Object.hasOwn(conversation, 'tokenHash'), false);

  const customerMessage = await fetch(`${baseUrl}/api/support/conversations/${conversation.id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${chatToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Bonjour, où se trouve mon colis ?' }),
  });
  assert.equal(customerMessage.status, 201);
  const inbox = await fetch(`${baseUrl}/api/admin/conversations`, { headers: { Cookie: cookie } });
  assert.equal((await inbox.json()).conversations[0].unread, true);

  const adminConversation = await fetch(`${baseUrl}/api/admin/conversations/${conversation.id}`, {
    headers: { Cookie: cookie },
  });
  assert.equal((await adminConversation.json()).conversation.messages.length, 1);
  const adminReply = await fetch(`${baseUrl}/api/admin/conversations/${conversation.id}/messages`, {
    method: 'POST',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text: 'Votre colis est en transit.' }),
  });
  assert.equal(adminReply.status, 201);
  const customerConversation = await fetch(`${baseUrl}/api/support/conversations/${conversation.id}`, {
    headers: { Authorization: `Bearer ${chatToken}` },
  });
  assert.equal((await customerConversation.json()).conversation.messages[1].text, 'Votre colis est en transit.');

  const unauthorizedConversation = await fetch(`${baseUrl}/api/support/conversations/${conversation.id}`, {
    headers: { Authorization: 'Bearer invalid' },
  });
  assert.equal(unauthorizedConversation.status, 404);
  const closedConversation = await fetch(`${baseUrl}/api/admin/conversations/${conversation.id}`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ status: 'closed' }),
  });
  assert.equal(closedConversation.status, 200);
  const replyToClosed = await fetch(`${baseUrl}/api/support/conversations/${conversation.id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${chatToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Un autre message' }),
  });
  assert.equal(replyToClosed.status, 400);

  const updated = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ status: 'DELIVERED', statusDescription: 'Colis remis au destinataire' }),
  });
  assert.equal(updated.status, 200);
  const updatedShipment = (await updated.json()).shipment;
  assert.equal(updatedShipment.currentStatus, 'DELIVERED');
  assert.equal(updatedShipment.events.at(-1).status, updatedShipment.currentStatus);
  const publicTracking = await fetch(`${baseUrl}/api/track/DEMO123456789`);
  const publicTrackingData = await publicTracking.json();
  assert.equal(publicTrackingData.shipment.currentStatus, 'DELIVERED');
  assert.equal(publicTrackingData.events.at(-1).status, publicTrackingData.shipment.currentStatus);

  const savedTrackingInfo = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789/tracking-info`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sourceLabel: 'Vérifié par le service client',
      estimatedDelivery: '2026-09-01',
    }),
  });
  assert.equal(savedTrackingInfo.status, 200);
  const trackingInfoData = await (await fetch(`${baseUrl}/api/track/DEMO123456789`)).json();
  assert.equal(trackingInfoData.trackingMeta.source, 'Vérifié par le service client');
  assert.equal(trackingInfoData.trackingMeta.estimatedDelivery, '2026-09-01');
  assert.equal(Number.isNaN(Date.parse(trackingInfoData.trackingMeta.verifiedAt)), false);
  assert.equal(trackingInfoData.trackingMeta.freshnessThresholdHours, 72);

  const invalidTrackingInfo = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789/tracking-info`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sourceLabel: 'Source', estimatedDelivery: '2026-02-31' }),
  });
  assert.equal(invalidTrackingInfo.status, 400);

  const settings = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      alertsEnabled: false,
      freshnessThresholdHours: 24,
      supportQuickReplies: ['Nous vérifions votre colis.'],
    }),
  });
  assert.equal(settings.status, 200);
  assert.deepEqual((await (await fetch(`${baseUrl}/api/config`)).json()), {
    alertsEnabled: false,
    freshnessThresholdHours: 24,
    trackingQuotaEnabled: false,
    freeMonthlyShipmentLimit: null,
  });

  const createdViewer = await fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      username: 'reviewer1',
      password: 'read-only-password-2026',
      role: 'viewer',
    }),
  });
  assert.equal(createdViewer.status, 201);

  const viewerLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'reviewer1', password: 'read-only-password-2026' }),
  });
  assert.equal(viewerLogin.status, 200);
  const viewerCookie = viewerLogin.headers.get('set-cookie').split(';')[0];

  const users = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: cookie } });
  assert.equal(users.status, 200);
  const viewerUsers = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: viewerCookie } });
  assert.equal(viewerUsers.status, 403);
  const viewerSettings = await fetch(`${baseUrl}/api/admin/settings`, { headers: { Cookie: viewerCookie } });
  assert.equal(viewerSettings.status, 403);
  const viewerOverview = await fetch(`${baseUrl}/api/admin/overview`, { headers: { Cookie: viewerCookie } });
  assert.deepEqual((await viewerOverview.json()).recentAudit, []);
  const viewerUpdate = await fetch(`${baseUrl}/api/admin/shipments/DEMO123456789`, {
    method: 'PATCH',
    headers: { Origin: origin, Cookie: viewerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'IN_TRANSIT' }),
  });
  assert.equal(viewerUpdate.status, 403);

  const disabledCarrier = await fetch(`${baseUrl}/api/admin/carriers/demo`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(disabledCarrier.status, 200);
  assert.equal((await (await fetch(`${baseUrl}/api/carriers`)).json()).carriers.length, 0);
  const enabledCarrier = await fetch(`${baseUrl}/api/admin/carriers/demo`, {
    method: 'PATCH',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(enabledCarrier.status, 200);

  const audit = await fetch(`${baseUrl}/api/admin/audit`, { headers: { Cookie: cookie } });
  assert.equal(audit.status, 200);
  assert.ok((await audit.json()).entries.some((entry) => entry.action === 'shipment_status_updated'));
  assert.ok(store.listAudit(20).some((entry) => entry.action === 'carrier_availability_updated'));
});

test('Supabase attachments are content-checked and served through private signed links', async (context) => {
  const { store } = await createTemporaryStore();
  const objects = new Map();
  const supabaseClient = {
    storage: {
      from(bucket) {
        assert.equal(bucket, 'atlas-private');
        return {
          async createSignedUploadUrl(path) {
            return { data: { token: `token-${path}`, signedUrl: `https://storage.example/upload/${path}` }, error: null };
          },
          async list(_path, { search }) {
            return {
              data: [...objects.entries()]
                .filter(([name]) => name.includes(search))
                .map(([name, bytes]) => ({ name, metadata: { size: bytes.length } })),
              error: null,
            };
          },
          async download(path) {
            return { data: new Blob([objects.get(path)]), error: null };
          },
          async createSignedUrl(path, _expiresIn, options) {
            return {
              data: { signedUrl: `https://storage.example/${path}${options.download ? '?download=1' : ''}` },
              error: null,
            };
          },
          async remove(paths) {
            paths.forEach((path) => objects.delete(path));
            return { data: paths, error: null };
          },
        };
      },
    },
  };
  const app = createApp({
    adminStore: store,
    adminAllowedOrigins: [origin],
    supabaseClient,
  });
  const server = app.listen(0);
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'rootadmin', password: 'local-admin-password-2026' }),
  });
  const { csrfToken } = await login.json();
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const headers = {
    Origin: origin,
    Cookie: cookie,
    'X-CSRF-Token': csrfToken,
    'Content-Type': 'application/json',
  };
  const uploadPath = '/api/admin/shipments/DEMO123456789/attachments/upload-url';
  const createUpload = (size = 4) => fetch(`${baseUrl}${uploadPath}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ fileName: 'proof.png', mediaType: 'image/png', size }),
  });
  const invalidUpload = await (await createUpload()).json();
  objects.set(invalidUpload.upload.storedName, Buffer.from('fake'));
  const invalidComplete = await fetch(
    `${baseUrl}/api/admin/shipments/DEMO123456789/attachments/complete`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(invalidUpload.upload),
    },
  );
  assert.equal(invalidComplete.status, 415);
  assert.equal(objects.has(invalidUpload.upload.storedName), false);
  assert.equal(store.listShipmentAttachments('DEMO123456789').length, 0);

  const imageBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r/8AAAAASUVORK5CYII=',
    'base64',
  );
  const validUpload = await (await createUpload(imageBytes.length)).json();
  objects.set(validUpload.upload.storedName, imageBytes);
  const completed = await fetch(
    `${baseUrl}/api/admin/shipments/DEMO123456789/attachments/complete`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(validUpload.upload),
    },
  );
  assert.equal(completed.status, 201);
  const { attachment } = await completed.json();
  assert.equal(attachment.isPublic, false);

  const privatePublicLink = await fetch(
    `${baseUrl}/api/track/DEMO123456789/attachments/${attachment.id}`,
    { redirect: 'manual' },
  );
  assert.equal(privatePublicLink.status, 404);
  const privateAdminLink = await fetch(`${baseUrl}${attachment.downloadUrl}`, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  });
  assert.equal(privateAdminLink.status, 302);
  assert.match(privateAdminLink.headers.get('location'), /download=1$/);

  const published = await fetch(`${baseUrl}/api/admin/attachments/${attachment.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ isPublic: true }),
  });
  assert.equal(published.status, 200);
  const publicLink = await fetch(
    `${baseUrl}/api/track/DEMO123456789/attachments/${attachment.id}`,
    { redirect: 'manual' },
  );
  assert.equal(publicLink.status, 302);
  assert.equal(publicLink.headers.get('location'), `https://storage.example/${attachment.storedName}`);

  const deleted = await fetch(`${baseUrl}/api/admin/attachments/${attachment.id}`, {
    method: 'DELETE',
    headers,
  });
  assert.equal(deleted.status, 204);
  assert.equal(objects.has(attachment.storedName), false);
});
