import Link from "next/link"

import { DayList } from "@/components/site/day-list"
import { NowLine } from "@/components/site/now-line"
import { PaintingFigure } from "@/components/site/painting-figure"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { count, givernyDate, plural } from "@/lib/format"
import type { Shelf as ShelfCounts } from "@/lib/server/archive"
import { hang, loadHome } from "@/lib/server/home"

// The page is rebuilt at most every five minutes, whoever visits: visitors never wake the world or
// a model, and the CPU it costs stays inside the Hobby plan (README, "Limits").
export const revalidate = 300

function Intro() {
  return (
    <div className="measure space-y-3">
      <h1 className="font-serif text-[30px] leading-[1.15] text-foreground md:text-[36px]">
        He lives on his own at Giverny, on the real clock and the real weather, and paints when and what he wants.
      </h1>
      <p className="text-[16px] text-text-secondary">
        Every painting here was made stroke by stroke in simulated oil from what he saw in his world, never from a prompt, and replays from its
        strokes. Nobody picks his subjects, and nothing you do here changes his day.{" "}
        <Link className="prose-link" href="/about">
          How it works
        </Link>
      </p>
    </div>
  )
}

function Unavailable({ reason }: { reason: "no-database" | "unreachable" }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>His world can’t be reached just now</EmptyTitle>
        <EmptyDescription>
          {reason === "no-database"
            ? "This copy of the site has no database, so there is no world to show. The paintings live with the world."
            : "The archive could not be read. He carries on regardless; the page will try again in a few minutes."}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

function Shelf({ s }: { s: ShelfCounts }) {
  return (
    <p className="text-[14px] text-muted-foreground">
      {count(s.finished)} finished
      {s.abandoned ? `, ${plural(s.abandoned, "abandoned", "abandoned")}` : ""}
      {s.inProgress ? `, ${plural(s.inProgress, "canvas", "canvases")} still under way` : ""}
      {s.destroyed ? `, ${plural(s.destroyed, "scraped down", "scraped down")}` : ""}
    </p>
  )
}

export default async function Home() {
  // the last five days here; the rest of the almanac is a click away, on /days
  const r = await loadHome(5)
  const today = givernyDate(new Date())
  return (
    <div className="mx-auto w-full max-w-6xl space-y-(--section) px-(--gutter) pt-8 md:pt-12">
      <div className="space-y-6">
        <Intro />
        {r.ok && r.home.now ? <NowLine now={r.home.now} /> : null}
      </div>

      {!r.ok ? (
        <Unavailable reason={r.reason} />
      ) : (
        <>
          <section aria-labelledby="latest-heading" className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h2 id="latest-heading" className="font-serif text-[26px] leading-tight md:text-[30px]">
                Off the easel
              </h2>
              {r.home.paintings.length ? <Shelf s={r.home.shelf} /> : null}
            </div>
            {r.home.paintings[0] ? (
              <PaintingFigure p={r.home.paintings[0]} size="lead" priority />
            ) : (
              <Empty className="raised">
                <EmptyHeader>
                  <EmptyTitle>Nothing has come off the easel yet</EmptyTitle>
                  <EmptyDescription>
                    He decides for himself when to paint and when a canvas is done. When he finishes one, or gives one up, it hangs here with its day
                    and a replay of every stroke.
                    {r.home.shelf.inProgress ? ` ${plural(r.home.shelf.inProgress, "canvas", "canvases")} under way.` : ""}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </section>

          <section aria-labelledby="days-heading" className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h2 id="days-heading" className="font-serif text-[26px] leading-tight md:text-[30px]">
                His days
              </h2>
              <Link className="prose-link text-[15px]" href="/days">
                Every day
              </Link>
            </div>
            {r.home.days.length ? (
              <DayList days={r.home.days} today={today} />
            ) : (
              <p className="text-[15px] text-muted-foreground">His first day has not begun.</p>
            )}
          </section>

          {r.home.paintings.length > 1 ? (
            <section id="paintings" aria-labelledby="paintings-heading" className="scroll-mt-6 space-y-5">
              <h2 id="paintings-heading" className="font-serif text-[26px] leading-tight md:text-[30px]">
                Earlier paintings
              </h2>
              <ul className="grid gap-x-(--gutter) gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {hang(r.home.paintings.slice(1)).map((p) => (
                  <li key={p.id}>
                    <PaintingFigure p={p} />
                  </li>
                ))}
              </ul>
              <p className="measure text-[14px] text-muted-foreground">
                Canvases still under way stay in the studio until he finishes or gives them up. A series is every canvas he has begun of one motif, in
                one kind of light, in one month.
              </p>
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
