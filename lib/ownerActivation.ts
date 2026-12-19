export function activationPasswordError(code?: string) {
  switch (code) {
    case "weak_password": return "Choose a stronger password and try again.";
    case "same_password": return "Choose a password different from your current password.";
    case "session_not_found":
    case "refresh_token_not_found":
    case "reauthentication_needed": return "Your session has expired. Sign in again, then retry activation.";
    case "over_request_rate_limit": return "Too many attempts. Wait a moment and try again.";
    default: return "Your password could not be saved. Try again or use password recovery.";
  }
}

export function invitationFailureMessage(code?: string) {
  return code === "email_exists"
    ? "This email already has an account or pending confirmation. If confirmation is pending, check your inbox. Verified owners can sign in and open the activation link."
    : "The invitation could not be delivered. Existing access was preserved. You can retry.";
}
