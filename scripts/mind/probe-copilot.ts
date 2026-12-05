// Probe the Copilot SDK on this Mac: who it signs in as, the two models' prices, and one tiny
// structured call to check the credit unit (nano-AIU / 1e9) against the published prices.
// Costs a fraction of one AI Credit. Run: npx tsx scripts/mind/probe-copilot.ts
import { ROUTINE_MODEL, STRONG_MODEL } from "../../lib/mind/copilot"
import { closeCopilot, describe, inProcess } from "../../lib/mind/copilot-sdk"

async function main() {
  const opts = { baseDirectory: `${process.env.HOME}/.lilyhour/copilot` }
  const d = await describe(opts, [STRONG_MODEL, ROUTINE_MODEL])
  console.log(JSON.stringify({ auth: { isAuthenticated: (d.auth as { isAuthenticated?: boolean }).isAuthenticated, authType: (d.auth as { authType?: string }).authType }, prices: d.prices, units: d.units }, null, 2))
  if (process.argv.includes("--no-call")) return
  const t = inProcess(opts)
  const r = await t.ask({
    model: ROUTINE_MODEL,
    system: "Answer with JSON only.",
    prompt: "Name one colour a painter sees in a winter shadow on snow, in one word.",
    schema: { type: "object", properties: { colour: { type: "string", maxLength: 20 } }, required: ["colour"], additionalProperties: false },
    timeoutMs: 30000,
  })
  console.log(JSON.stringify(r, null, 2))
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => closeCopilot())
