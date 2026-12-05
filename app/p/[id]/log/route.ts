import { serveCanvas } from "@/lib/server/canvas-route"

export const runtime = "nodejs"

export async function GET(_req: Request, ctx: RouteContext<"/p/[id]/log">) {
  const { id } = await ctx.params
  return serveCanvas(id, "log")
}
