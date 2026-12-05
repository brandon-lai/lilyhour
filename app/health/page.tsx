import type { Metadata } from "next"

import { count, givernyClock, givernyDate, mindShort, plural, realDay, shortDay } from "@/lib/format"
import { FAIL_STREAK, health, type Health } from "@/lib/server/health"
import { db, hasDatabase } from "@/lib/sim/db"
import { cn } from "@/lib/utils"

export const metadata: Metadata = {
  title: "Is he running?",
  description: "Whether Lilyhour's painter is running on his own: the last tick, ticks and errors today, days with no human fix, and what today has cost.",
}

// Read at most once a minute, whoever asks; reading it never steps the world.
export const revalidate = 60

async function read(): Promise<{ ok: true; h: Health } | { ok: false; why: string }> {
  if (!hasDatabase) return { ok: false, why: "This copy of the site has no database, so there is no world to check." }
  try {
    return { ok: true, h: await health(db()) }
  } catch (e) {
    console.error("health page", e)
    return { ok: false, why: "The world’s database could not be read just now." }
  }
}

function at(iso: string): string {
  const day = givernyDate(iso)
  return `${givernyClock(iso)}${day === givernyDate(new Date()) ? "" : `, ${realDay(day, false)}`}`
}

function Row({ term, children, note }: { term: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 border-t border-border py-3 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-6">
      <dt className="text-[15px] text-text-secondary">{term}</dt>
      <dd className="min-w-0 text-[15px] text-foreground tabular-nums">
        {children}
        {note ? <span className="block text-[14px] text-muted-foreground">{note}</span> : null}
      </dd>
    </div>
  )
}

const REASONS = { "went live": "since he went live", "world code changed": "since the world’s code last changed", intervention: "since the last human intervention" } as const

export default async function HealthPage() {
  const r = await read()
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-(--gutter) pt-8 md:pt-12">
      <div className="space-y-3">
        <h1 className="font-serif text-[clamp(2rem,1.2rem+3vw,3rem)] leading-[1.1] text-foreground">Is he running?</h1>
        <p className="measure text-[17px] text-text-secondary">
          Every minute a scheduler in the database asks whether the world is due a step, and if it is, the world takes one. Nobody steps it by
          hand. This page reads the record of those steps; times are Giverny time.
        </p>
      </div>

      {!r.ok ? (
        <p className="measure raised rounded-lg px-4 py-3 text-[15px] text-foreground">{r.why}</p>
      ) : (
        <Report h={r.h} />
      )}

      <p className="measure text-[14px] text-muted-foreground">
        The same record, as JSON:{" "}
        <a className="prose-link" href="/api/health">
          /api/health
        </a>
        . Neither shows a secret.
      </p>
    </div>
  )
}

function Report({ h }: { h: Health }) {
  const failing = h.failedInARow >= FAIL_STREAK
  const stopped = failing ? `No: his last ${count(h.failedInARow)} ticks failed, and the world is retrying every five minutes.` : "No: his world has stopped stepping."
  const retrying = h.ok && h.lastTick && !h.lastTick.ok ? " His last step failed and will be tried again." : ""
  const state =
    (h.live ? (h.ok ? "Yes, on his own." : stopped) : h.ok ? "Yes, in rehearsal. He has not gone live yet." : `${stopped} He has not gone live yet.`) + retrying
  return (
    <>
      <p className={cn("font-serif text-[26px] leading-tight text-balance", h.ok ? "text-foreground" : "text-destructive")}>{state}</p>
      <dl className="border-b border-border">
        <Row
          term="Last tick"
          note={
            h.lastTick
              ? `${h.lastTick.ok ? "Finished cleanly" : "Failed"}, ${plural(h.lastTick.steps, "step")}${h.lastTick.wallMs != null ? ` in ${(h.lastTick.wallMs / 1000).toFixed(1)} s` : ""}, ${mindShort(h.lastTick.mind)}, weather from ${h.lastTick.weather === "seasonal" ? "the seasonal model" : (h.lastTick.weather ?? "nowhere yet")}`
              : undefined
          }
        >
          {h.lastTick ? at(h.lastTick.at) : "None yet"}
        </Row>
        <Row term="Ticks today" note={h.today.busy ? `${plural(h.today.busy, "call")} turned away because a tick was already running` : undefined}>
          {count(h.today.ticks)}
        </Row>
        <Row term="Errors today" note={h.lastTick?.error && !h.lastTick.ok ? h.lastTick.error : undefined}>
          {count(h.today.errors)}
        </Row>
        <Row term="Days with no human fix" note={h.noFix ? `${REASONS[h.noFix.reason]}, ${at(h.noFix.since)}` : "He is not live yet"}>
          {h.noFix ? count(h.noFix.days) : "–"}
        </Row>
        <Row
          term="Cost today"
          note={`AI Credits: ${h.today.credits.toFixed(2)} of a daily cap of ${h.today.creditCap}. Hosting is on free plans. Compute today: ${h.today.cpuSeconds.toFixed(1)} s.`}
        >
          ${h.cost.hostingUsd.toFixed(2)}
        </Row>
        {h.week ? (
          <Row
            term="His week"
            note={`Painted on ${plural(h.week.daysPainted, "day")} since ${h.week.since === h.liveSince ? "he went live" : "this day last week"}, ${at(h.week.since)}. Canvases count by the day they left the easel.`}
          >
            {`${count(h.week.begun)} begun, ${count(h.week.finished)} finished, ${count(h.week.abandoned)} given up, ${count(h.week.destroyed)} destroyed`}
          </Row>
        ) : null}
        {h.days.length ? (
          <Row term="Cost per day" note="Each day in Giverny, by the hours each tick lived through. AI Credits stay at zero while the simple mind runs.">
            <ul className="space-y-0.5">
              {h.days.map((d) => (
                <li key={d.day} className="pl-[2ch] -indent-[2ch]">
                  {`${shortDay(d.day)}: ${d.credits.toFixed(2)} credits, ${d.cpuSeconds.toFixed(1)} s compute, ${plural(d.ticks, "tick")}, ${plural(d.errors, "error")}`}
                </li>
              ))}
            </ul>
          </Row>
        ) : null}
        <Row term="His world" note={h.world ? `Run to ${at(h.world.simAt)}; next step due at ${at(h.world.nextTickAt)}` : undefined}>
          {h.world ? (h.world.behindMinutes <= 5 ? "Up to date" : `${plural(h.world.behindMinutes, "minute")} behind`) : "Not created"}
        </Row>
        <Row term="Scheduler" note={h.cron?.lastRun ? `Last asked at ${at(h.cron.lastRun)}` : undefined}>
          {h.cron ? (h.cron.status ?? "No runs yet") : "Not visible from here"}
        </Row>
        <Row term="His fixed core" note="The part of his identity that can’t change, checked against its fingerprint on every tick">
          {h.code.identityCoreUnchanged == null ? "Not checked" : h.code.identityCoreUnchanged ? "Unchanged" : "Changed"}
        </Row>
        <Row term="World code" note={h.code.ticking && h.code.ticking !== h.code.deployed ? `Deployed ${h.code.deployed}; the world last ticked on ${h.code.ticking}` : undefined}>
          <span className="text-[14px]">{h.code.ticking ?? h.code.deployed}</span>
        </Row>
        <Row term="Live since">{h.liveSince ? `${givernyClock(h.liveSince)}, ${realDay(givernyDate(h.liveSince))}` : "Not yet"}</Row>
      </dl>
    </>
  )
}
