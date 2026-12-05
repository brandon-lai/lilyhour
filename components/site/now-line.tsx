import type { Now } from "@/lib/server/now"
import { givernyClock } from "@/lib/format"

import { GivernyClock } from "./giverny-clock"

/** The one piece of the PRD's Live view in Phase 1: where he is and what he is doing, in one line. */
export function NowLine({ now }: { now: Now }) {
  return (
    <section aria-labelledby="now-heading" className="raised px-4 py-3.5 md:px-5 md:py-4">
      <h2 id="now-heading" className="sr-only">
        Now in Giverny
      </h2>
      <p className="text-[17px] leading-normal">
        <GivernyClock initial={now.readAt} />
        {now.weather ? <>: {now.weather}.</> : "."}{" "}
        <span className="text-foreground">{now.doing}</span>
      </p>
      <p className="mt-1 text-[13px] text-muted-foreground">
        As of the world’s last step, at <span className="tabular-nums">{givernyClock(now.simAt)}</span> in Giverny.
        {now.weatherSource === "seasonal" ? " The weather service did not answer, so the weather is his world’s seasonal estimate." : null}
        {!now.live ? " He has not gone live yet." : null}
      </p>
    </section>
  )
}
