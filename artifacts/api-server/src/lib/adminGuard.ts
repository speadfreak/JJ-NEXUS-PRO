import type { Request, Response, NextFunction } from "express";
import { timingSafeEqual } from "node:crypto";

/**
 * Admin-token guard for sensitive endpoints (Exness account data,
 * credential vault). FAILS CLOSED: without NEXUS_ADMIN_TOKEN set on the
 * server, guarded endpoints return 503 and never data.
 */
export function requireAdminToken(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.NEXUS_ADMIN_TOKEN?.trim();
  if (!expected) {
    res.status(503).json({
      error:
        "NEXUS_ADMIN_TOKEN is not set on the server. These endpoints are disabled until it is configured.",
      code: "ADMIN_TOKEN_NOT_CONFIGURED",
    });
    return;
  }
  const provided = String(req.header("x-nexus-admin-token") || "");
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    res.status(401).json({ error: "Invalid or missing admin token", code: "UNAUTHORIZED" });
    return;
  }
  next();
}
