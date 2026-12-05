import { ChevronRight } from "lucide-react"
import Link from "next/link"

import type { DayEntry } from "@/lib/server/archive"
import { numbered } from "@/components/site/painting-figure"
import { duration, hisDay, mindLabel, realDay } from "@/lib/format"

const VERB: Record<string, string> = { finished: "Finished", abandoned: "Gave up", destroyed: "Scraped down" }

/** The day in a line, for the closed row: plain text, because a summary is itself the control. */
function line(d: DayEntry, today: boolean): string {
  const out: string[] = []
  if (d.dawn) out.push(`Dawn: ${d.dawn}.`)
  const s = d.summary
  if (!s) out.push(today ? "The day is not over yet." : "No record of the day.")
  else out.push(s.minutes > 0 ? `Painted for ${duration(s.minutes)}.` : "Did not paint.")
  for (const e of d.ended) out.push(`${VERB[e.status] ?? "Ended"} “${numbered(e)}”.`)
  return out.join(" ")
}

function Block({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 md:grid-cols-[9rem_minmax(0,1fr)] md:gap-6">
      <p className="text-[13px] text-muted-foreground md:pt-1">{label}</p>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

function Words({ label, text, mind }: { label: string; text: string; mind: string }) {
  return (
    <Block label={label}>
      <p className="measure font-serif text-[17px] leading-relaxed whitespace-pre-line text-foreground">{text}</p>
      <p className="mt-1 text-[13px] text-muted-foreground">Written by {mindLabel(mind)}.</p>
    </Block>
  )
}

function Day({ d, today }: { d: DayEntry; today: boolean }) {
  // A scraped-down canvas links to its record page (title, dates, no image), so the day hides nothing.
  const shown = d.ended
  return (
    <li className="border-t border-border">
      <details className="group/day" open={today}>
        <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 rounded-md py-3 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden
            className="mt-1.5 size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-(--dur-quick) motion-safe:ease-(--ease-out) group-open/day:rotate-90"
          />
          <span className="grid min-w-0 flex-1 gap-x-6 gap-y-0.5 md:grid-cols-[13rem_minmax(0,1fr)]">
            <span>
              <span className="font-serif text-[19px] leading-snug text-foreground">{hisDay(d.day)}</span>
              <span className="block text-[13px] text-muted-foreground">
                {realDay(d.day)}
                {today ? ", today" : ""}
              </span>
            </span>
            <span className="text-[15px] leading-snug text-text-secondary md:pt-0.5">
              {line(d, today)}
              {d.wentLive ? <span className="block text-[13px] text-muted-foreground">Went live at {d.wentLive}; until then the day was rehearsal.</span> : null}
            </span>
          </span>
        </summary>
        <div className="space-y-5 pt-1 pb-6 pl-7">
          {shown.length ? (
            <Block label="Off the easel">
              <ul className="space-y-1 text-[15px]">
                {shown.map((e) => (
                  <li key={e.id}>
                    {VERB[e.status]}{" "}
                    <Link className="prose-link" href={`/p/${e.id}`}>
                      {numbered(e)}
                    </Link>
                  </li>
                ))}
              </ul>
            </Block>
          ) : null}
          {d.plan ? <Words label="Morning plan" text={d.plan.text} mind={d.plan.mind} /> : null}
          {d.reflection ? <Words label="Night reflection" text={d.reflection.text} mind={d.reflection.mind} /> : null}
          {d.journal ? <Words label="Journal" text={d.journal.text} mind={d.journal.mind} /> : null}
          {d.summary?.formed?.length ? (
            <Block label="Came to believe">
              <ul className="measure space-y-1 font-serif text-[17px] leading-relaxed">
                {d.summary.formed.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </Block>
          ) : null}
          {d.summary?.retired?.length ? (
            <Block label="Let go of">
              <ul className="measure space-y-1 font-serif text-[17px] leading-relaxed text-text-secondary">
                {d.summary.retired.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </Block>
          ) : null}
          {!d.plan && !d.reflection && !d.journal ? <p className="text-[15px] text-muted-foreground">He wrote nothing down this day.</p> : null}
        </div>
      </details>
    </li>
  )
}

/**
 * His days, newest first, as an almanac. Rehearsal days (simulated over the real weather of those
 * days, before he went live) sit below a line that says so; they are never passed off as lived.
 */
export function DayList({ days, today }: { days: DayEntry[]; today: string }) {
  const firstRehearsal = days.findIndex((d) => d.kind === "rehearsal" && !d.wentLive)
  return (
    <ol className="border-b border-border">
      {days.flatMap((d, i) => {
        const row = <Day key={d.day} d={d} today={d.day === today} />
        if (i !== firstRehearsal) return [row]
        return [
          <li key="rehearsal-line" className="border-t border-border py-4">
            <p className="measure text-[14px] text-muted-foreground">
              The days below are the rehearsal: his world run over the real weather of those days. They were simulated, not lived in real
              time, and the paintings from them are labelled that way.
            </p>
          </li>,
          row,
        ]
      })}
    </ol>
  )
}
