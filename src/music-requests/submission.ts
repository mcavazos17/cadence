// The create endpoint uses HTTP 409 for several unrelated admission decisions.
// Only a matching Cadence problem code and status establish which one occurred.
const admissionProblems: Readonly<Record<string, number>> = {
  request_limit: 409,
  request_history_limit: 409,
  request_operation_conflict: 409,
  request_library_unavailable: 503,
  requests_disabled: 404,
};
export function admissionProblem(status: number, value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || !('errorCode' in value)) return;
  const code = value.errorCode;
  if (typeof code === 'string' && admissionProblems[code] === status) return code;
}

export interface SubmissionNotice { message: string; requestsLabel?: string }
export function submissionNotice(error: unknown): SubmissionNotice {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  switch (code) {
    case 'request_limit':
      return { message: 'The server’s request queue is full. Try again later or ask the server owner to review pending requests.', requestsLabel: 'View requests' };
    case 'request_history_limit':
      return { message: 'The server’s request history is full. Ask the server owner to make room for new requests.' };
    case 'request_library_unavailable':
      return { message: 'The server can’t add requests while its library is unavailable. Try again when the library is online.' };
    case 'requests_disabled':
      return { message: 'Requests are disabled on this server. Ask the server owner to enable them.' };
    case 'access_denied':
      return { message: 'This device needs request access. Ask the server owner to grant it, then try again.' };
    case 'approval_required':
      return { message: 'Reconnect this device to your server, then try again.' };
    case 'rate_limited':
      return { message: 'Too many attempts. Wait a moment, then try again.' };
    case 'request_operation_conflict':
      return { message: 'The server already used this confirmation for another selection. Search again to request this release.' };
    default:
      return { message: 'The request could not be confirmed. Check Requests before trying again.', requestsLabel: 'Check Requests' };
  }
}
