/** Relay transports put the session token in a query; never copy it into Vite diagnostics. */
export function redactRelayLog(message: string): string {
  return message.replace(/([?&](?:token|key)=)[^&#\s]*/gi, "$1[redacted]");
}
