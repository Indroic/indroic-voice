import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export function verifyBearerToken(
  req: IncomingMessage,
  expectedToken: string
): boolean {
  if (!expectedToken) {
    return false;
  }
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return false;
  }
  const provided = header.slice("Bearer ".length).trim();
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedToken, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}
