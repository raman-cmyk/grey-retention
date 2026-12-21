export const claudeConnectorCallback = 'https://claude.ai/api/mcp/auth_callback'
export const clientDesignConsentPath = '/api/client-design/authorize'

export const clientDesignConsentHeaders = {
  'Content-Security-Policy': `default-src 'none'; form-action 'self' ${claudeConnectorCallback}; frame-ancestors 'none'; base-uri 'none'`,
  // The native form needs its Origin header for the same-origin CSRF check.
  'Referrer-Policy': 'same-origin'
}
