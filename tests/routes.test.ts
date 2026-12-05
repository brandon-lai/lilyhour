// The routes that run the world refuse anyone without the tick secret. Run with no DATABASE_URL:
// a request with the right secret then gets 503, which proves it passed the check.
import { test } from "node:test"
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"

delete process.env.DATABASE_URL
const SECRET = randomBytes(32).toString("hex")
process.env.LILYHOUR_TICK_SECRET = SECRET

const req = (path: string, auth?: string, method = "POST") =>
  new Request(`http://localhost${path}`, { method, headers: auth ? { authorization: auth } : {}, body: method === "POST" ? "{}" : undefined })

test("/api/tick answers 401 without the secret, and with a wrong one", async () => {
  const { POST, GET } = await import("../app/api/tick/route")
  // (a trailing space is no test: fetch trims header values, as HTTP does)
  for (const auth of [undefined, "", `Bearer ${SECRET.slice(1)}`, `Bearer ${SECRET}0`, SECRET, `Basic ${SECRET}`, `bearer ${SECRET}`]) {
    const r = await POST(req("/api/tick", auth))
    assert.equal(r.status, 401, `auth ${JSON.stringify(auth)}`)
    assert.equal(r.headers.get("cache-control"), "no-store")
  }
  assert.equal((await GET(req("/api/tick", undefined, "GET"))).status, 401)
  assert.equal((await POST(req("/api/tick", `Bearer ${SECRET}`))).status, 503)
})

test("/api/mind answers 401 without the secret", async () => {
  const { POST } = await import("../app/api/mind/route")
  assert.equal((await POST(req("/api/mind"))).status, 401)
  assert.equal((await POST(req("/api/mind", `Bearer ${"0".repeat(64)}`))).status, 401)
})

test("a short secret authorises nothing", async () => {
  const { hasTickSecret } = await import("../lib/server/auth")
  process.env.LILYHOUR_TICK_SECRET = "short"
  try {
    assert.equal(hasTickSecret(req("/api/tick", "Bearer short")), false)
  } finally {
    process.env.LILYHOUR_TICK_SECRET = SECRET
  }
})
