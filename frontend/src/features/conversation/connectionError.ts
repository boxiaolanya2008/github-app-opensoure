export const CONNECTION_ERROR_PATTERN =
  /ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNABORTED|EPIPE|ECONN|timed out|error sending request|connection (?:error|closed|refused|reset|lost)|client error \(Connect\)|WebSocket connection lost|WebSocket transport|transport unavailable|Failed to connect to|socket hang up|network error|fetch failed/i;

export function isConnectionError(text: string | null | undefined): boolean {
  if (typeof text !== 'string' || text.trim().length === 0) return false;
  return CONNECTION_ERROR_PATTERN.test(text);
}
