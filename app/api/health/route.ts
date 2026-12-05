// Is he running on his own? For anyone checking from outside (the Phase 1 gate: fourteen days
// with no human fix). Reads only; no secrets.
import { db, hasDatabase } from "@/lib/sim/db"
import { health } from "@/lib/server/health"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const cache = { "cache-control": "public, max-age=0, s-maxage=30, stale-while-revalidate=30" }

export async function GET() {
  if (!hasDatabase) return Response.json({ ok: false, error: "no database is configured on this deployment" }, { status: 503, headers: cache })
  try {
    const h = await health(db())
    return Response.json(h, { status: 200, headers: cache })
  } catch (e) {
    return Response.json({ ok: false, error: `health check failed: ${String((e as Error).message).slice(0, 200)}` }, { status: 500, headers: { "cache-control": "no-store" } })
  }
}
