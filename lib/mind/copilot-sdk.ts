// The Copilot SDK runtime, in-process. Only two places load this module: the local runner on
// Brandon's Mac (the SDK's default auth, his signed-in user, which is his own use) and the
// /api/mind function on Vercel (a fine-grained token Brandon makes himself, COPILOT_GITHUB_TOKEN).
// The tick function never loads it: the runtime is 179 MB and does not fit beside the engine.
import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk"
import type { AskRequest, AskResult, Transport } from "./copilot"
import { estimateCredits } from "./copilot"

interface Held {
  client: CopilotClient
  started: Promise<void>
}

const KEY = Symbol.for("lilyhour.copilot")
type G = typeof globalThis & { [KEY]?: Held }

/**
 * Set when a script runs under a Copilot CLI (as when an agent runs it): they would point the
 * runtime at that CLI's own install and session store. Lilyhour's runtime is its own.
 */
const INHERITED = ["COPILOT_CLI_PATH", "COPILOT_CLI", "COPILOT_HOME", "COPILOT_AGENT_SESSION_ID", "COPILOT_SKILLS_DIRS", "COPILOT_CLI_RESOLVED_DIST_DIR", "COPILOT_CLI_BINARY_VERSION"]

function held(opts: { token?: string; baseDirectory: string }): Held {
  const g = globalThis as G
  if (g[KEY]) return g[KEY]
  for (const k of INHERITED) delete process.env[k]
  const client = new CopilotClient({
    // "empty": no skills, memory or cross-session store; this is not a coding agent
    mode: "empty",
    runtime: RuntimeConnection.forInProcess({ baseDirectory: opts.baseDirectory }),
    github: opts.token ? { token: opts.token } : undefined,
    observability: { logLevel: "error" },
  })
  const h: Held = { client, started: client.start() }
  g[KEY] = h
  return h
}

export function inProcess(opts: { token?: string; baseDirectory: string }): Transport {
  return {
    async ask(r: AskRequest): Promise<AskResult> {
      const { client, started } = held(opts)
      await started
      const session = await client.createSession({
        model: r.model,
        systemMessage: { mode: "replace", content: r.system },
        tools: { availableTools: [] },
        // no tools exist, so nothing should ever ask; if something does, the answer is no
        permissions: { onRequest: () => ({ kind: "reject", feedback: "No tools here." }) },
        state: { enableCrossSessionStore: false },
      })
      let nano = 0
      let priced = true
      let inputTokens = 0
      let outputTokens = 0
      const off = session.on("assistant.usage", (e) => {
        const d = e.data
        inputTokens += d.inputTokens ?? 0
        outputTokens += d.outputTokens ?? 0
        if (d.copilotUsage && Number.isFinite(d.copilotUsage.totalNanoAiu)) nano += d.copilotUsage.totalNanoAiu
        else priced = false
      })
      try {
        const msg = await session.sendAndWait(
          {
            prompt: r.prompt,
            responseSchema: r.schema,
            attachments: (r.images ?? []).map((data) => ({ type: "blob" as const, data, mimeType: "image/webp" })),
          },
          r.timeoutMs,
        )
        const text = msg?.data.content ?? ""
        if (!text) throw new Error("no answer")
        // usage events can trail the final message by a tick of the event loop
        await new Promise((res) => setTimeout(res, 50))
        const credits = priced && nano > 0 ? nano / 1e9 : estimateCredits(r.model, inputTokens, outputTokens)
        return { text, credits, inputTokens, outputTokens, estimated: !(priced && nano > 0) }
      } finally {
        off()
        await session.disconnect().catch(() => {})
        await client.deleteSession(session.sessionId).catch(() => {})
      }
    },
  }
}

/** For scripts: stop the runtime so the process can exit. */
export async function closeCopilot(): Promise<void> {
  const g = globalThis as G
  const h = g[KEY]
  if (!h) return
  delete g[KEY]
  await h.client.stop().catch(() => [])
}

/** For the probe script: who the runtime is signed in as, and the two models' prices. */
export async function describe(opts: { token?: string; baseDirectory: string }, models: string[]) {
  const { client, started } = held(opts)
  await started
  const auth = await client.getAuthStatus()
  const list = await client.listModels()
  const prices = list.filter((m) => models.includes(m.id)).map((m) => ({ id: m.id, billing: m.billing }))
  let units: unknown
  try {
    units = await (client.rpc as unknown as { models: { listTokenPriceUnits: () => Promise<unknown> } }).models.listTokenPriceUnits()
  } catch (e) {
    units = `unavailable: ${(e as Error).message}`
  }
  return { auth, prices, units }
}
