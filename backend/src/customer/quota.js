export class CustomerQuotaError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'CustomerQuotaError'
    this.status = status
    this.code = code
  }
}

export async function getVerifiedCustomer(req, supabaseClient) {
  if (!supabaseClient) {
    throw new CustomerQuotaError(
      503,
      'CUSTOMER_AUTH_UNAVAILABLE',
      'La connexion client sécurisée n’est pas configurée.',
    )
  }

  const authorization = req.get('authorization') || ''
  const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(authorization)
  if (!match) {
    throw new CustomerQuotaError(
      401,
      'CUSTOMER_AUTH_REQUIRED',
      'Connectez-vous avec une adresse e-mail vérifiée pour utiliser le suivi gratuit.',
    )
  }

  const { data, error } = await supabaseClient.auth.getUser(match[1])
  if (error || !data?.user) {
    throw new CustomerQuotaError(401, 'CUSTOMER_SESSION_INVALID', 'Votre session client a expiré.')
  }
  if (!data.user.email_confirmed_at) {
    throw new CustomerQuotaError(
      403,
      'CUSTOMER_EMAIL_UNVERIFIED',
      'Confirmez votre adresse e-mail avant de suivre un colis.',
    )
  }

  return { id: data.user.id, email: data.user.email }
}

export async function getCustomerQuota(supabaseClient, userId, monthlyLimit) {
  const { data, error } = await supabaseClient.rpc('get_customer_tracking_quota', {
    p_user_id: userId,
    p_monthly_limit: monthlyLimit,
  })
  if (error) {
    throw new Error(`Impossible de vérifier le quota de suivi: ${error.message}`)
  }
  const quota = Array.isArray(data) ? data[0] : data
  if (
    !quota ||
    typeof quota.allowed !== 'boolean' ||
    !Number.isInteger(quota.used) ||
    !Number.isInteger(quota.monthly_limit) ||
    !Number.isInteger(quota.remaining) ||
    typeof quota.period !== 'string'
  ) {
    throw new Error('La réponse du quota de suivi est invalide.')
  }
  return quota
}

export async function reserveCustomerShipment(
  supabaseClient,
  userId,
  trackingNumber,
  monthlyLimit,
) {
  const { data, error } = await supabaseClient.rpc('reserve_customer_tracking_shipment', {
    p_user_id: userId,
    p_tracking_number: trackingNumber,
    p_monthly_limit: monthlyLimit,
  })
  if (error) {
    throw new Error(`Impossible de réserver le quota de suivi: ${error.message}`)
  }
  const quota = Array.isArray(data) ? data[0] : data
  if (
    !quota ||
    typeof quota.allowed !== 'boolean' ||
    !Number.isInteger(quota.used) ||
    !Number.isInteger(quota.monthly_limit) ||
    !Number.isInteger(quota.remaining) ||
    typeof quota.period !== 'string'
  ) {
    throw new Error('La réponse de réservation du quota est invalide.')
  }
  return quota
}
