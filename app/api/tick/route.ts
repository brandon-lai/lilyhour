// The world's tick. Only Supabase pg_cron calls it (through pg_net, with the secret it keeps in
// Vault); visitors never reach a model or the world from here. See lib/sim/tick.ts.
import { hasTickSecret, unauthorised } from "@/lib/server/auth"
import { db, hasDatabase } from "@/lib/sim/db"
import { tick } from "@/lib/sim/tick"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// a tick starts new steps for 25 s at most (15 s with the Copilot mind) and finishes the one it is in
export const maxDuration = 120

const noStore = { "cache-control": "no-store" }

export async function POST(req: Request) {
  if (!hasTickSecret(req)) return unauthorised()
  if (!hasDatabase) return Response.json({ error: "no database is configured on this deployment" }, { status: 503, headers: noStore })
  const r = await tick(db(), { kind: "live" })
  return Response.json(r, { status: r.ok ? 200 : 500, headers: noStore })
}

export async function GET(req: Request) {
  if (!hasTickSecret(req)) return unauthorised()
  return Response.json({ error: "use POST" }, { status: 405, headers: { ...noStore, allow: "POST" } })
}
