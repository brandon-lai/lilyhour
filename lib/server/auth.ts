import { createHash, timingSafeEqual } from "node:crypto"

/**
 * True when the request carries `Authorization: Bearer <LILYHOUR_TICK_SECRET>`. Both sides are
 * hashed first so the comparison takes the same time whatever the length. With no secret
 * configured, nothing is authorised.
 */
export function hasTickSecret(req: Request): boolean {
  const secret = process.env.LILYHOUR_TICK_SECRET
  if (!secret || secret.length < 32) return false
  const got = createHash("sha256").update(req.headers.get("authorization") ?? "").digest()
  const want = createHash("sha256").update(`Bearer ${secret}`).digest()
  return timingSafeEqual(got, want)
}

export function unauthorised(): Response {
  return Response.json({ error: "unauthorised" }, { status: 401, headers: { "cache-control": "no-store" } })
}
