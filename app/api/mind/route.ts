// The Copilot mind's one door on Vercel. The tick calls it (with the tick secret) when
// LILYHOUR_MIND=copilot; it holds the Copilot SDK runtime, which is too big to share the tick's
// function. It runs only with a fine-grained token Brandon makes himself (COPILOT_GITHUB_TOKEN);
// without one it says so and the tick falls back to the simple mind. Visitors cannot reach it.
import { hasTickSecret, unauthorised } from "@/lib/server/auth"
import { ALLOWED_MODELS, type AskRequest } from "@/lib/mind/copilot"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

const noStore = { "cache-control": "no-store" }
const MAX_BODY = 1_500_000
const MAX_TEXT = 60_000
const MAX_IMAGES = 2
const MAX_IMAGE = 400_000

function bad(why: string, status = 400): Response {
  return Response.json({ error: why }, { status, headers: noStore })
}

function parse(body: unknown): AskRequest | string {
  if (!body || typeof body !== "object") return "body must be a JSON object"
  const b = body as Record<string, unknown>
  if (typeof b.model !== "string" || !ALLOWED_MODELS.includes(b.model)) return "model not allowed"
  if (typeof b.system !== "string" || b.system.length > MAX_TEXT) return "system must be a string"
  if (typeof b.prompt !== "string" || b.prompt.length > MAX_TEXT) return "prompt must be a string"
  if (!b.schema || typeof b.schema !== "object") return "schema must be an object"
  const images = b.images === undefined ? undefined : b.images
  if (images !== undefined && (!Array.isArray(images) || images.length > MAX_IMAGES || images.some((x) => typeof x !== "string" || x.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(x))))
    return "images must be at most two base64 strings"
  const timeoutMs = typeof b.timeoutMs === "number" ? Math.max(1000, Math.min(40_000, b.timeoutMs)) : 20_000
  return { model: b.model, system: b.system, prompt: b.prompt, schema: b.schema as Record<string, unknown>, images: images as string[] | undefined, timeoutMs }
}

export async function POST(req: Request) {
  if (!hasTickSecret(req)) return unauthorised()
  const token = process.env.COPILOT_GITHUB_TOKEN
  if (!token) return bad("the Copilot mind has no token on this deployment", 503)
  const length = Number(req.headers.get("content-length") ?? 0)
  if (length > MAX_BODY) return bad("too large", 413)
  let raw: string
  try {
    raw = await req.text()
  } catch {
    return bad("could not read the body")
  }
  if (raw.length > MAX_BODY) return bad("too large", 413)
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return bad("body is not JSON")
  }
  const ask = parse(body)
  if (typeof ask === "string") return bad(ask)
  try {
    const { inProcess } = await import("@/lib/mind/copilot-sdk")
    const r = await inProcess({ token, baseDirectory: "/tmp/lilyhour-copilot" }).ask(ask)
    return Response.json(r, { headers: noStore })
  } catch (e) {
    // the message only: a runtime error never carries the token, and the tick logs this text
    return bad(`the model call failed: ${String((e as Error).message ?? e).slice(0, 300)}`, 502)
  }
}

export async function GET(req: Request) {
  if (!hasTickSecret(req)) return unauthorised()
  return Response.json({ error: "use POST" }, { status: 405, headers: { ...noStore, allow: "POST" } })
}
