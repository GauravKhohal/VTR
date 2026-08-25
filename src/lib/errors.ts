// Thrown by requestFashnTryOn() when the server rejects a try-on request for
// an auth/credit reason (401/402) rather than a generic Fashn.ai failure —
// lets callers route to the login modal or buy-credits modal instead of
// showing a plain error message.
export class AuthRequiredError extends Error {}
export class InsufficientCreditsError extends Error {}
