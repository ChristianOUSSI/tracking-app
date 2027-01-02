import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const PASSWORD_BYTES = 64
const PASSWORD_OPTIONS = { N: 16384, r: 8, p: 1 }
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,48}$/
const USER_ROLES = new Set(['admin', 'operator', 'viewer'])
const AUDIT_LIMIT = 1000
const CHAT_TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/i
const MAX_CHAT_MESSAGE_LENGTH = 2000
const MAX_SUPPORT_QUICK_REPLIES = 8
const DEFAULT_ADMIN_SETTINGS = Object.freeze({
  alertsEnabled: true,
  freshnessThresholdHours: 72,
  supportQuickReplies: [
    'Bonjour, nous vérifions votre suivi et revenons vers vous.',
    'Pouvez-vous nous confirmer votre adresse de livraison ?',
    'Votre colis est en cours de vérification auprès du transporteur.',
  ],
})

function isValidDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export class AdminStoreError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AdminStoreError'
  }
}

async function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, PASSWORD_BYTES, PASSWORD_OPTIONS)
  return `${salt.toString('hex')}:${hash.toString('hex')}`
}

async function verifyPassword(password, encodedHash) {
  const [saltHex, hashHex] = String(encodedHash || '').split(':')
  if (!saltHex || !hashHex || !/^[a-f0-9]{32}$/i.test(saltHex) || !/^[a-f0-9]{128}$/i.test(hashHex)) {
    return false
  }

  const expected = Buffer.from(hashHex, 'hex')
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), PASSWORD_BYTES, PASSWORD_OPTIONS)
  return timingSafeEqual(expected, actual)
}

function publicUser(user) {
  const safeUser = { ...user }
  delete safeUser.passwordHash
  return safeUser
}

function validateNewUser({ username, password, role }) {
  if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) {
    throw new AdminStoreError('Le nom d’utilisateur doit contenir 3 à 48 caractères alphanumériques, points, tirets ou tirets bas.')
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new AdminStoreError('Le mot de passe doit contenir de 12 à 256 caractères.')
  }
  if (!USER_ROLES.has(role)) throw new AdminStoreError('Ce rôle administrateur est inconnu.')
}

function validateLoadedState(loaded) {
  if (!loaded || !Array.isArray(loaded.users) || !Array.isArray(loaded.audit)) {
    throw new Error('Le fichier d’état admin ne respecte pas le format attendu.')
  }
  if (loaded.users.some((user) => (
    !user ||
    typeof user.id !== 'string' ||
    typeof user.username !== 'string' ||
    !USERNAME_PATTERN.test(user.username) ||
    !USER_ROLES.has(user.role) ||
    typeof user.disabled !== 'boolean' ||
    typeof user.passwordHash !== 'string'
  ))) {
    throw new Error('Le fichier d’état admin contient un compte invalide.')
  }
  if (
    loaded.carriers !== undefined &&
    (!loaded.carriers || typeof loaded.carriers !== 'object' || Array.isArray(loaded.carriers) ||
      Object.values(loaded.carriers).some((enabled) => typeof enabled !== 'boolean'))
  ) {
    throw new Error('Le fichier d’état admin contient une configuration transporteur invalide.')
  }
  if (
    loaded.shipmentLocations !== undefined &&
    (!loaded.shipmentLocations || typeof loaded.shipmentLocations !== 'object' || Array.isArray(loaded.shipmentLocations) ||
      Object.values(loaded.shipmentLocations).some((position) => (
        !position ||
        !Number.isFinite(position.latitude) ||
        !Number.isFinite(position.longitude) ||
        position.latitude < -90 || position.latitude > 90 ||
        position.longitude < -180 || position.longitude > 180
      )))
  ) {
    throw new Error('Le fichier d’état admin contient une position de colis invalide.')
  }
  if (
    loaded.attachments !== undefined &&
    (!Array.isArray(loaded.attachments) || loaded.attachments.some((attachment) => (
      !attachment ||
      typeof attachment.id !== 'string' ||
      typeof attachment.trackingNumber !== 'string' ||
      typeof attachment.storedName !== 'string' ||
      !/^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/.test(attachment.storedName) ||
      typeof attachment.isPublic !== 'boolean'
    )))
  ) {
    throw new Error('Le fichier d’état admin contient une pièce jointe invalide.')
  }
  if (
    loaded.conversations !== undefined &&
    (!Array.isArray(loaded.conversations) || loaded.conversations.some((conversation) => (
      !conversation ||
      typeof conversation.id !== 'string' ||
      typeof conversation.trackingNumber !== 'string' ||
      !CHAT_TOKEN_HASH_PATTERN.test(conversation.tokenHash) ||
      !['open', 'closed'].includes(conversation.status) ||
      !Array.isArray(conversation.messages)
    )))
  ) {
    throw new Error('Le fichier d’état admin contient une conversation invalide.')
  }
  if (
    loaded.shipmentOverrides !== undefined &&
    (!loaded.shipmentOverrides || typeof loaded.shipmentOverrides !== 'object' || Array.isArray(loaded.shipmentOverrides) ||
      Object.values(loaded.shipmentOverrides).some((shipment) => (
        !shipment ||
        typeof shipment.currentStatus !== 'string' ||
        !Array.isArray(shipment.events)
      )))
  ) {
    throw new Error('Le fichier d’état admin contient des statuts de colis invalides.')
  }
  if (
    loaded.shipmentTrackingMetadata !== undefined &&
    (!loaded.shipmentTrackingMetadata || typeof loaded.shipmentTrackingMetadata !== 'object' ||
      Array.isArray(loaded.shipmentTrackingMetadata) ||
      Object.values(loaded.shipmentTrackingMetadata).some((metadata) => (
        !metadata ||
        typeof metadata.sourceLabel !== 'string' ||
        metadata.sourceLabel.length > 120 ||
        (metadata.estimatedDelivery !== null &&
          !isValidDateOnly(metadata.estimatedDelivery))
      )))
  ) {
    throw new Error('Le fichier d’état admin contient des informations de suivi invalides.')
  }
  if (
    loaded.settings !== undefined &&
    (!loaded.settings ||
      typeof loaded.settings.alertsEnabled !== 'boolean' ||
      !Number.isInteger(loaded.settings.freshnessThresholdHours) ||
      loaded.settings.freshnessThresholdHours < 1 ||
      loaded.settings.freshnessThresholdHours > 720 ||
      !Array.isArray(loaded.settings.supportQuickReplies) ||
      loaded.settings.supportQuickReplies.length > MAX_SUPPORT_QUICK_REPLIES ||
      loaded.settings.supportQuickReplies.some((reply) =>
        typeof reply !== 'string' || !reply.trim() || reply.length > 200))
  ) {
    throw new Error('Le fichier d’état admin contient des réglages invalides.')
  }
}

function compareTokenHash(storedHash, receivedHash) {
  if (!CHAT_TOKEN_HASH_PATTERN.test(storedHash || '') || !CHAT_TOKEN_HASH_PATTERN.test(receivedHash || '')) {
    return false
  }
  return timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(receivedHash, 'hex'))
}

function withoutChatToken(conversation) {
  const safeConversation = { ...conversation }
  delete safeConversation.tokenHash
  return safeConversation
}

export function createAdminStore({
  filePath = resolve('data/admin-state.json'),
  bootstrapUsername,
  bootstrapPassword,
  stateAdapter = null,
} = {}) {
  let state = null
  let writeQueue = Promise.resolve()
  let dummyPasswordHash

  function prepareState(loaded) {
    validateLoadedState(loaded)
    if (!loaded.carriers) loaded.carriers = {}
    if (!loaded.shipmentLocations) loaded.shipmentLocations = {}
    if (!loaded.shipmentOverrides) loaded.shipmentOverrides = {}
    if (!loaded.shipmentTrackingMetadata) loaded.shipmentTrackingMetadata = {}
    if (!loaded.settings) loaded.settings = { ...DEFAULT_ADMIN_SETTINGS }
    if (!loaded.attachments) loaded.attachments = []
    if (!loaded.conversations) loaded.conversations = []
    return loaded
  }

  async function persist(nextState) {
    const temporaryPath = `${filePath}.${randomUUID()}.tmp`
    await mkdir(dirname(filePath), { recursive: true })
    try {
      await writeFile(temporaryPath, JSON.stringify(nextState), { encoding: 'utf8', mode: 0o600 })
      await rename(temporaryPath, filePath)
    } finally {
      await rm(temporaryPath, { force: true })
    }
  }

  function transact(update) {
    const operation = writeQueue.then(async () => {
      if (stateAdapter) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const current = await stateAdapter.load()
          const nextState = JSON.parse(JSON.stringify(prepareState(current.state)))
          const result = await update(nextState)
          const revision = await stateAdapter.compareAndSwap(nextState, Number(current.revision))
          if (revision !== null) {
            state = nextState
            return result
          }
        }
        throw new Error('L’état partagé a été modifié trop souvent; réessayez.')
      }
      const nextState = JSON.parse(JSON.stringify(state))
      const result = await update(nextState)
      await persist(nextState)
      state = nextState
      return result
    })
    writeQueue = operation.catch(() => {})
    return operation
  }

  function appendAuditTo(nextState, { actorId = null, action, target = '', details = '' }) {
    nextState.audit.unshift({
      id: randomUUID(),
      actorId,
      action: String(action).slice(0, 80),
      target: String(target).slice(0, 120),
      details: String(details).slice(0, 240),
      createdAt: new Date().toISOString(),
    })
    nextState.audit.length = Math.min(nextState.audit.length, AUDIT_LIMIT)
  }

  return {
    async initialize() {
      if ((bootstrapUsername && !bootstrapPassword) || (!bootstrapUsername && bootstrapPassword)) {
        throw new Error('ADMIN_USERNAME et ADMIN_PASSWORD doivent être définis ensemble.')
      }
      if (bootstrapUsername && !USERNAME_PATTERN.test(bootstrapUsername)) {
        throw new Error('ADMIN_USERNAME ne respecte pas le format attendu.')
      }
      if (bootstrapPassword && bootstrapPassword.length < 16) {
        throw new Error('ADMIN_PASSWORD doit contenir au moins 16 caractères.')
      }

      dummyPasswordHash = await hashPassword(randomBytes(32).toString('hex'))
      if (stateAdapter) {
        const remoteState = await stateAdapter.load()
        state = prepareState(remoteState.state)
      } else {
        try {
          const content = await readFile(filePath, 'utf8')
          state = prepareState(JSON.parse(content))
        } catch (error) {
          if (error.code !== 'ENOENT') {
            if (error instanceof SyntaxError) {
              throw new Error('Le fichier d’état admin est illisible.', { cause: error })
            }
            throw error
          }
          state = {
            users: [],
            audit: [],
            carriers: {},
            shipmentLocations: {},
            shipmentOverrides: {},
            shipmentTrackingMetadata: {},
            settings: { ...DEFAULT_ADMIN_SETTINGS },
            attachments: [],
            conversations: [],
          }
        }
      }

      if (bootstrapUsername && state.users.length === 0) {
        const passwordHash = await hashPassword(bootstrapPassword)
        const user = {
          id: randomUUID(),
          username: bootstrapUsername,
          role: 'admin',
          disabled: false,
          passwordHash,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        if (stateAdapter) {
          await transact((nextState) => {
            if (nextState.users.some((candidate) => candidate.role === 'admin' && !candidate.disabled)) {
              return false
            }
            nextState.users.push(user)
            appendAuditTo(nextState, {
              actorId: user.id,
              action: 'bootstrap_admin_created',
              target: user.username,
            })
            return true
          })
        } else {
          state.users.push(user)
          appendAuditTo(state, {
            actorId: user.id,
            action: 'bootstrap_admin_created',
            target: user.username,
          })
          await persist(state)
        }
      }

      if (!state.users.length && !stateAdapter) await persist(state)
      const enabled = state.users.some((user) => user.role === 'admin' && !user.disabled)
      return { enabled, userCount: state.users.length }
    },

    async refresh() {
      if (!stateAdapter) return
      const operation = writeQueue.then(async () => {
        const current = await stateAdapter.load()
        state = prepareState(current.state)
      })
      writeQueue = operation.catch(() => {})
      return operation
    },

    isEnabled() {
      return state?.users.some((user) => user.role === 'admin' && !user.disabled) || false
    },

    async authenticate(username, password) {
      const user = state.users.find(
        (candidate) => candidate.username.toLowerCase() === String(username).toLowerCase(),
      )
      const verified = await verifyPassword(
        typeof password === 'string' ? password : '',
        user?.passwordHash || dummyPasswordHash,
      )
      return verified && user && !user.disabled ? publicUser(user) : null
    },

    getUser(id) {
      const user = state.users.find((candidate) => candidate.id === id && !candidate.disabled)
      return user ? publicUser(user) : null
    },

    listUsers() {
      return state.users.map(publicUser).sort((a, b) => a.username.localeCompare(b.username))
    },

    async createUser(input, actorId) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new AdminStoreError('Les informations du compte sont invalides.')
      }
      validateNewUser(input)
      const passwordHash = await hashPassword(input.password)
      return transact((nextState) => {
        if (nextState.users.some((user) => user.username.toLowerCase() === input.username.toLowerCase())) {
          throw new AdminStoreError('Ce nom d’utilisateur existe déjà.')
        }
        const user = {
          id: randomUUID(),
          username: input.username,
          role: input.role,
          disabled: false,
          passwordHash,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        nextState.users.push(user)
        appendAuditTo(nextState, {
          actorId,
          action: 'user_created',
          target: user.username,
          details: `role=${user.role}`,
        })
        return publicUser(user)
      })
    },

    async updateUser(userId, changes, actorId) {
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
        throw new AdminStoreError('Les modifications du compte sont invalides.')
      }
      if (userId === actorId && changes.role !== undefined) {
        throw new AdminStoreError('Un administrateur ne peut pas modifier son propre rôle.')
      }
      if (changes.role !== undefined && !USER_ROLES.has(changes.role)) {
        throw new AdminStoreError('Ce rôle administrateur est inconnu.')
      }
      if (changes.disabled !== undefined && typeof changes.disabled !== 'boolean') {
        throw new AdminStoreError('L’état utilisateur doit être activé ou désactivé.')
      }
      if (
        changes.password !== undefined &&
        (typeof changes.password !== 'string' || changes.password.length < 12 || changes.password.length > 256)
      ) {
        throw new AdminStoreError('Le mot de passe doit contenir de 12 à 256 caractères.')
      }
      const passwordHash = changes.password ? await hashPassword(changes.password) : null

      return transact((nextState) => {
        const user = nextState.users.find((candidate) => candidate.id === userId)
        if (!user) throw new AdminStoreError('Cet utilisateur admin n’existe pas.')
        if (user.id === actorId && changes.disabled === true) {
          throw new AdminStoreError('Vous ne pouvez pas désactiver votre propre compte.')
        }

        const becomesInactiveAdmin =
          user.role === 'admin' &&
          !user.disabled &&
          (changes.disabled === true || (changes.role !== undefined && changes.role !== 'admin'))
        if (
          becomesInactiveAdmin &&
          nextState.users.filter((candidate) => candidate.role === 'admin' && !candidate.disabled).length <= 1
        ) {
          throw new AdminStoreError('Le dernier compte admin actif ne peut pas être désactivé ou rétrogradé.')
        }

        if (changes.role !== undefined) user.role = changes.role
        if (changes.disabled !== undefined) user.disabled = changes.disabled
        if (passwordHash) user.passwordHash = passwordHash
        user.updatedAt = new Date().toISOString()
        appendAuditTo(nextState, {
          actorId,
          action: 'user_updated',
          target: user.username,
          details: [changes.role && `role=${changes.role}`, changes.disabled !== undefined && `disabled=${changes.disabled}`, passwordHash && 'password_reset'].filter(Boolean).join(','),
        })
        return publicUser(user)
      })
    },

    async recordAudit(entry) {
      return transact((nextState) => appendAuditTo(nextState, entry))
    },

    listAudit(limit = 100) {
      return state.audit.slice(0, Math.max(1, Math.min(Number(limit) || 100, 250)))
    },

    isCarrierEnabled(code) {
      return state.carriers[code] !== false
    },

    listCarrierSettings() {
      return { ...state.carriers }
    },

    async setCarrierEnabled(code, enabled, actorId) {
      if (typeof enabled !== 'boolean') {
        throw new AdminStoreError('L’état du transporteur doit être activé ou désactivé.')
      }
      return transact((nextState) => {
        nextState.carriers[code] = enabled
        appendAuditTo(nextState, {
          actorId,
          action: 'carrier_availability_updated',
          target: code,
          details: `enabled=${enabled}`,
        })
        return enabled
      })
    },

    getShipmentLocation(trackingNumber) {
      const position = state.shipmentLocations[trackingNumber]
      return position ? { ...position } : null
    },

    getShipmentOverride(trackingNumber) {
      const override = state.shipmentOverrides[trackingNumber]
      return override ? JSON.parse(JSON.stringify(override)) : null
    },

    listShipmentOverrides() {
      return JSON.parse(JSON.stringify(state.shipmentOverrides))
    },

    getShipmentTrackingMetadata(trackingNumber) {
      const metadata = state.shipmentTrackingMetadata[trackingNumber]
      return metadata ? { ...metadata } : { sourceLabel: '', estimatedDelivery: null }
    },

    async setShipmentTrackingMetadata(trackingNumber, changes, actorId) {
      const sourceLabel = changes?.sourceLabel
      const estimatedDelivery = changes?.estimatedDelivery
      if (
        typeof sourceLabel !== 'string' ||
        sourceLabel.length > 120 ||
        (estimatedDelivery !== null &&
          !isValidDateOnly(estimatedDelivery))
      ) {
        throw new AdminStoreError('La source ou la date estimée est invalide.')
      }
      const metadata = {
        sourceLabel: sourceLabel.trim(),
        estimatedDelivery,
      }
      return transact((nextState) => {
        nextState.shipmentTrackingMetadata[trackingNumber] = metadata
        appendAuditTo(nextState, {
          actorId,
          action: 'shipment_tracking_metadata_updated',
          target: trackingNumber,
          details: `source=${metadata.sourceLabel || 'default'},eta=${metadata.estimatedDelivery || 'none'}`,
        })
        return { ...metadata }
      })
    },

    getSettings() {
      return JSON.parse(JSON.stringify(state.settings))
    },

    async updateSettings(changes, actorId) {
      const current = state.settings
      const updated = { ...current, ...changes }
      if (
        Object.keys(changes || {}).some((key) => !['alertsEnabled', 'freshnessThresholdHours', 'supportQuickReplies'].includes(key)) ||
        typeof updated.alertsEnabled !== 'boolean' ||
        !Number.isInteger(updated.freshnessThresholdHours) ||
        updated.freshnessThresholdHours < 1 ||
        updated.freshnessThresholdHours > 720 ||
        !Array.isArray(updated.supportQuickReplies) ||
        updated.supportQuickReplies.length > MAX_SUPPORT_QUICK_REPLIES ||
        updated.supportQuickReplies.some((reply) =>
          typeof reply !== 'string' || !reply.trim() || reply.length > 200)
      ) {
        throw new AdminStoreError('Vérifiez les alertes, le délai de fraîcheur et les réponses rapides.')
      }
      updated.supportQuickReplies = updated.supportQuickReplies.map((reply) => reply.trim())
      return transact((nextState) => {
        nextState.settings = updated
        appendAuditTo(nextState, {
          actorId,
          action: 'admin_settings_updated',
          details: `alerts=${updated.alertsEnabled},freshness_hours=${updated.freshnessThresholdHours}`,
        })
        return JSON.parse(JSON.stringify(updated))
      })
    },

    async setShipmentOverride(trackingNumber, shipment, actorId) {
      if (
        !shipment ||
        typeof shipment.currentStatus !== 'string' ||
        !Array.isArray(shipment.events)
      ) {
        throw new AdminStoreError('Les informations du colis sont invalides.')
      }
      const override = {
        currentStatus: shipment.currentStatus,
        events: JSON.parse(JSON.stringify(shipment.events)),
      }
      return transact((nextState) => {
        nextState.shipmentOverrides[trackingNumber] = override
        appendAuditTo(nextState, {
          actorId,
          action: 'shipment_status_updated',
          target: trackingNumber,
          details: `status=${shipment.currentStatus}`,
        })
        return JSON.parse(JSON.stringify(override))
      })
    },

    async setShipmentLocation(trackingNumber, position, actorId) {
      if (
        !position ||
        !Number.isFinite(position.latitude) ||
        !Number.isFinite(position.longitude) ||
        position.latitude < -90 || position.latitude > 90 ||
        position.longitude < -180 || position.longitude > 180
      ) {
        throw new AdminStoreError('Les coordonnées de cette position sont invalides.')
      }
      const savedPosition = {
        latitude: position.latitude,
        longitude: position.longitude,
        precision: 'approximate',
        updatedAt: new Date().toISOString(),
      }
      return transact((nextState) => {
        nextState.shipmentLocations[trackingNumber] = savedPosition
        appendAuditTo(nextState, {
          actorId,
          action: 'shipment_location_updated',
          target: trackingNumber,
          details: `${savedPosition.latitude.toFixed(5)},${savedPosition.longitude.toFixed(5)}`,
        })
        return { ...savedPosition }
      })
    },

    listShipmentAttachments(trackingNumber, publicOnly = false) {
      return state.attachments
        .filter((attachment) => attachment.trackingNumber === trackingNumber && (!publicOnly || attachment.isPublic))
        .map((attachment) => ({ ...attachment }))
    },

    getAttachment(id) {
      const attachment = state.attachments.find((item) => item.id === id)
      return attachment ? { ...attachment } : null
    },

    async addShipmentAttachment(attachment, actorId) {
      return transact((nextState) => {
        nextState.attachments.push({ ...attachment })
        appendAuditTo(nextState, {
          actorId,
          action: 'shipment_attachment_added',
          target: attachment.trackingNumber,
          details: `${attachment.fileName} · ${attachment.size} bytes`,
        })
        return { ...attachment }
      })
    },

    async setAttachmentVisibility(id, isPublic, actorId) {
      if (typeof isPublic !== 'boolean') {
        throw new AdminStoreError('La visibilité du document est invalide.')
      }
      return transact((nextState) => {
        const attachment = nextState.attachments.find((item) => item.id === id)
        if (!attachment) throw new AdminStoreError('Cette pièce jointe est introuvable.')
        attachment.isPublic = isPublic
        appendAuditTo(nextState, {
          actorId,
          action: 'shipment_attachment_visibility_updated',
          target: attachment.trackingNumber,
          details: `public=${isPublic}`,
        })
        return { ...attachment }
      })
    },

    async removeAttachment(id, actorId) {
      return transact((nextState) => {
        const index = nextState.attachments.findIndex((item) => item.id === id)
        if (index < 0) throw new AdminStoreError('Cette pièce jointe est introuvable.')
        const [attachment] = nextState.attachments.splice(index, 1)
        appendAuditTo(nextState, {
          actorId,
          action: 'shipment_attachment_removed',
          target: attachment.trackingNumber,
          details: attachment.fileName,
        })
        return { ...attachment }
      })
    },

    async createConversation({ id, trackingNumber, tokenHash }) {
      if (
        typeof id !== 'string' ||
        typeof trackingNumber !== 'string' ||
        !CHAT_TOKEN_HASH_PATTERN.test(tokenHash || '')
      ) {
        throw new AdminStoreError('Les informations de la conversation sont invalides.')
      }
      return transact((nextState) => {
        if (nextState.conversations.some((conversation) => conversation.id === id)) {
          throw new AdminStoreError('Cette conversation existe déjà.')
        }
        const now = new Date().toISOString()
        const conversation = {
          id,
          trackingNumber,
          tokenHash,
          status: 'open',
          unread: false,
          createdAt: now,
          updatedAt: now,
          messages: [],
        }
        nextState.conversations.unshift(conversation)
        appendAuditTo(nextState, {
          action: 'support_conversation_created',
          target: trackingNumber,
        })
        return withoutChatToken(conversation)
      })
    },

    getCustomerConversation(id, tokenHash) {
      const conversation = state.conversations.find((item) => item.id === id)
      if (!conversation || !compareTokenHash(conversation.tokenHash, tokenHash)) return null
      return withoutChatToken(conversation)
    },

    listConversations() {
      return state.conversations
        .slice()
        .sort((first, second) => Date.parse(second.updatedAt) - Date.parse(first.updatedAt))
        .map((conversation) => ({
          id: conversation.id,
          trackingNumber: conversation.trackingNumber,
          status: conversation.status,
          unread: conversation.unread,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
          messageCount: conversation.messages.length,
          lastMessage: conversation.messages[conversation.messages.length - 1] || null,
        }))
    },

    getAdminConversation(id) {
      const conversation = state.conversations.find((item) => item.id === id)
      return conversation ? withoutChatToken(conversation) : null
    },

    async markConversationRead(id) {
      const current = state.conversations.find((item) => item.id === id)
      if (!current) return null
      if (!current.unread) return withoutChatToken(current)
      return transact((nextState) => {
        const conversation = nextState.conversations.find((item) => item.id === id)
        if (!conversation) return null
        if (!conversation.unread) return withoutChatToken(conversation)
        conversation.unread = false
        conversation.adminReadAt = new Date().toISOString()
        return withoutChatToken(conversation)
      })
    },

    async addConversationMessage(id, { sender, text, actorId = null, actorName = '' }) {
      if (!['customer', 'admin'].includes(sender) || typeof text !== 'string') {
        throw new AdminStoreError('Le message est invalide.')
      }
      const normalizedText = [...text]
        .filter((character) => {
          const code = character.charCodeAt(0)
          return !((code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127)
        })
        .join('')
        .trim()
      if (!normalizedText || normalizedText.length > MAX_CHAT_MESSAGE_LENGTH) {
        throw new AdminStoreError('Le message doit contenir entre 1 et 2 000 caractères.')
      }
      return transact((nextState) => {
        const conversation = nextState.conversations.find((item) => item.id === id)
        if (!conversation) throw new AdminStoreError('Cette conversation est introuvable.')
        if (conversation.status === 'closed') {
          throw new AdminStoreError('Cette conversation est clôturée.')
        }
        const message = {
          id: randomUUID(),
          sender,
          senderName: sender === 'admin' ? String(actorName).slice(0, 48) : 'Client',
          text: normalizedText,
          createdAt: new Date().toISOString(),
        }
        conversation.messages.push(message)
        conversation.messages = conversation.messages.slice(-300)
        conversation.updatedAt = message.createdAt
        conversation.unread = sender === 'customer'
        appendAuditTo(nextState, {
          actorId,
          action: sender === 'customer' ? 'support_customer_message' : 'support_admin_reply',
          target: conversation.trackingNumber,
        })
        return { ...message }
      })
    },

    async setConversationStatus(id, status, actorId) {
      if (!['open', 'closed'].includes(status)) {
        throw new AdminStoreError('Le statut de cette conversation est invalide.')
      }
      return transact((nextState) => {
        const conversation = nextState.conversations.find((item) => item.id === id)
        if (!conversation) throw new AdminStoreError('Cette conversation est introuvable.')
        conversation.status = status
        conversation.updatedAt = new Date().toISOString()
        appendAuditTo(nextState, {
          actorId,
          action: 'support_conversation_status_updated',
          target: conversation.trackingNumber,
          details: `status=${status}`,
        })
        return withoutChatToken(conversation)
      })
    },
  }
}
