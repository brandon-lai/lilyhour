import { ArrowLeft } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import { Player } from "@/components/player/player"
import { altText, endedLine, livedNote, numbered, NumberedTitle } from "@/components/site/painting-figure"
import { ShareButton } from "@/components/site/share-button"
import { count, daysSpanned, duration, givernyClock, hisDay, LABEL, mindLabel, pigmentName, plural, realDay, verdictWords } from "@/lib/format"
import { BAND_WORDS, FAMILY_WORDS } from "@/lib/mind/perceive"
import { destroyedRecord, painting, type Painting } from "@/lib/server/archive"
import { db, hasDatabase } from "@/lib/sim/db"
import { SITE_NAME, SITE_URL } from "@/lib/site"

// A finished painting never changes, but its series can grow, so the page is rebuilt at most hourly.
export const revalidate = 3600

// Nothing is built ahead: each page is rendered on its first visit and then served from the cache.
export function generateStaticParams(): { id: string }[] {
  return []
}

type Found = { kind: "painting"; p: Painting } | { kind: "destroyed"; d: NonNullable<Awaited<ReturnType<typeof destroyedRecord>>>; id: number }

const load = cache(async (raw: string): Promise<Found | null> => {
  if (!hasDatabase || !/^\d{1,9}$/.test(raw)) return null
  const sql = db()
  const id = Number(raw)
  const p = await painting(sql, id)
  if (p) return { kind: "painting", p }
  const d = await destroyedRecord(sql, id)
  return d ? { kind: "destroyed", d, id } : null
})

// The rehearsal label travels with the painting wherever it is shared, like the AI label does.
function shareText(p: Painting): string {
  const note = livedNote(p)
  return `“${numbered(p)}”, painted stroke by stroke by ${SITE_NAME}, an AI simulation inspired by Claude Monet. Not a work by Claude Monet.${note ? ` ${note}.` : ""}`
}

export async function generateMetadata({ params }: PageProps<"/p/[id]">): Promise<Metadata> {
  const { id } = await params
  const f = await load(id)
  if (!f) return { title: "Not found" }
  if (f.kind === "destroyed") return { title: f.d.title, description: `A canvas he scraped down. ${LABEL}`, robots: { index: false } }
  const p = f.p
  const note = livedNote(p)
  const description = `${endedLine(p)}, after ${plural(p.sittings, "sitting")}. ${note ? `${note}. ` : ""}${LABEL}`
  const image = { url: `/p/${p.id}/og.png`, width: 1200, height: 630, alt: altText(p) }
  const title = numbered(p)
  return {
    title,
    description,
    alternates: { canonical: `/p/${p.id}` },
    openGraph: { type: "article", siteName: SITE_NAME, locale: "en_GB", title, description, url: `/p/${p.id}`, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 border-t border-border py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
      <dt className="text-[14px] text-muted-foreground">{term}</dt>
      <dd className="min-w-0 text-[15px] text-foreground">{children}</dd>
    </div>
  )
}

function Said({ label, text, mind, day }: { label: string; text: string; mind: string; day?: string }) {
  return (
    <div className="space-y-2">
      <h3 className="text-[14px] text-muted-foreground">
        {label}
        {day ? `, ${hisDay(day)}` : ""}
      </h3>
      <p className="measure font-serif text-[19px] leading-relaxed whitespace-pre-line text-foreground">{text}</p>
      <p className="text-[13px] text-muted-foreground">Written by {mindLabel(mind)}.</p>
    </div>
  )
}

function Destroyed({ id, d }: { id: number; d: Extract<Found, { kind: "destroyed" }>["d"] }) {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-(--gutter) pt-8 pb-4 md:pt-12">
      <Back />
      <h1 className="font-serif text-[clamp(2rem,1.2rem+3vw,3rem)] leading-[1.1] text-foreground">{d.title}</h1>
      <p className="measure text-[16px] text-text-secondary">
        He scraped this canvas down{d.endedDay ? ` on ${hisDay(d.endedDay)}` : ""}, after {plural(d.sittings, "sitting")}. When he destroys a canvas
        only its record is kept: no image, and no strokes to replay.
      </p>
      <p className="text-[14px] text-muted-foreground">
        Canvas {id}, begun {hisDay(d.begunDay)}. {LABEL}
      </p>
      {d.lived !== "live" ? (
        <p className="measure text-[14px] text-muted-foreground">
          {d.lived === "rehearsal"
            ? "Begun and scraped down in the rehearsal. It was simulated over the real weather of those days, not lived in real time."
            : "Begun in the rehearsal, scraped down after he went live. Its rehearsal sittings were simulated over the real weather of those days, not lived in real time."}
        </p>
      ) : null}
    </div>
  )
}

function Back() {
  return (
    <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-[15px] text-link no-underline hover:underline">
      <ArrowLeft aria-hidden className="size-4" />
      The archive
    </Link>
  )
}

export default async function PaintingPage({ params }: PageProps<"/p/[id]">) {
  const { id } = await params
  const f = await load(id)
  if (!f) notFound()
  if (f.kind === "destroyed") return <Destroyed id={f.id} d={f.d} />
  const p = f.p
  const note = livedNote(p)
  const ended = p.status === "abandoned" ? "Abandoned" : "Finished"
  const palette = (p.intent.palette ?? []).map(pigmentName)
  const days = daysSpanned(p.begunDay, p.endedDay)
  const others = p.siblings.filter((s) => s.id !== p.id)
  const lightWords = `${BAND_WORDS[p.light.band as keyof typeof BAND_WORDS] ?? p.light.band}, in ${FAMILY_WORDS[p.light.family as keyof typeof FAMILY_WORDS] ?? p.light.family}`
  const minds = [...new Set([p.thoughtMind, ...p.sittingRows.map((s) => s.mind)].filter((m): m is string => !!m))]

  return (
    <article className="mx-auto w-full max-w-5xl space-y-(--section) px-(--gutter) pt-8 pb-4 md:pt-12">
      <header className="space-y-4">
        <Back />
        <h1 className="font-serif text-[clamp(2rem,1.2rem+3vw,3rem)] leading-[1.1] text-balance text-foreground">{p.title}</h1>
        <div className="space-y-1 text-[15px]">
          <p className="text-text-secondary">
            {endedLine(p)}, after {plural(p.sittings, "sitting")}.{p.of > 1 ? ` Canvas ${p.n}\u00a0of\u00a0${p.of} in its series.` : ""}
          </p>
          <p className="text-muted-foreground">{LABEL}</p>
          {note ? (
            <p className="text-muted-foreground">
              {note}. {p.lived === "part" ? "Its rehearsal sittings were" : "It was"} simulated over the real weather of those days, not lived in real time.
            </p>
          ) : null}
        </div>
      </header>

      <Player
        id={p.id}
        alt={altText(p)}
        width={p.width}
        height={p.height}
        strokes={p.strokes}
        halfSha={p.halfSha}
        ended={ended}
        sittings={p.sittingRows.map((s) => ({ day: s.day, startedAt: s.startedAt, weather: s.weather }))}
      />

      <section aria-labelledby="why" className="space-y-6">
        <h2 id="why" className="font-serif text-[26px] leading-tight text-foreground">
          Why it exists
        </h2>
        {p.reason ? <Said label="What made him begin it" text={p.reason} mind={p.thoughtMind ?? "simple"} day={p.begunDay} /> : null}
        {p.intentText ? <Said label="What he set out to do" text={p.intentText} mind={p.intent.mind ?? p.thoughtMind ?? "simple"} /> : null}
        {p.firstPlan ? <Said label="His plan that morning" text={p.firstPlan.text} mind={p.firstPlan.mind} day={p.firstPlan.day} /> : null}
        {p.lastJournal ? (
          <Said label={p.status === "abandoned" ? "His journal the day he gave it up" : "His journal the day he finished it"} text={p.lastJournal.text} mind={p.lastJournal.mind} day={p.lastJournal.day} />
        ) : null}
      </section>

      <section aria-labelledby="sittings" className="space-y-4">
        <h2 id="sittings" className="font-serif text-[26px] leading-tight text-foreground">
          The sittings
        </h2>
        <ol className="border-b border-border">
          {p.sittingRows.map((s) => {
            const end = new Date(new Date(s.startedAt).getTime() + s.minutes * 60000)
            return (
              <li key={s.n} className="grid gap-1 border-t border-border py-4 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-6">
                <div>
                  <p className="text-[15px] text-foreground">
                    {s.n}. {hisDay(s.day)}
                  </p>
                  <p className="text-[14px] text-muted-foreground tabular-nums">
                    {givernyClock(s.startedAt)} to {givernyClock(end)}, {duration(s.minutes)}, {count(s.strokes)} strokes
                  </p>
                </div>
                <div className="min-w-0 space-y-1">
                  {s.weather ? <p className="text-[15px] text-text-secondary">{s.weather}</p> : null}
                  {s.words ? <p className="measure font-serif text-[17px] leading-snug text-foreground">“{s.words}”</p> : null}
                  <p className="text-[13px] text-muted-foreground">
                    {verdictWords(s.verdict).replace(/^./, (c) => c.toUpperCase())}. {s.live ? "Lived live" : "In the rehearsal"}, decided by {mindLabel(s.mind)}.
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      <section aria-labelledby="record" className="space-y-4">
        <h2 id="record" className="font-serif text-[26px] leading-tight text-foreground">
          The record
        </h2>
        <dl className="border-b border-border">
          <Row term="Begun">
            {hisDay(p.begunDay)}
            <span className="block text-[14px] text-muted-foreground">{realDay(p.begunDay)}</span>
          </Row>
          <Row term={ended}>
            {hisDay(p.endedDay)}
            <span className="block text-[14px] text-muted-foreground">{realDay(p.endedDay)}</span>
          </Row>
          <Row term="Sittings">
            {count(p.sittings)}, over {plural(days, "day")}
          </Row>
          <Row term="At the easel">{duration(p.minutes)}</Row>
          <Row term="Strokes">{count(p.strokes)}, every one in the log the timelapse replays</Row>
          <Row term="The light">{lightWords}</Row>
          {palette.length ? <Row term="Palette">{palette.join(", ")}</Row> : null}
          {p.status === "finished" ? <Row term="Signed">{p.signed ? "Dated 1903 in the corner. He never signs a name here." : "Left unsigned"}</Row> : null}
          <Row term="Made by">{minds.length ? minds.map((m) => mindLabel(m)).join("; ") : mindLabel("simple")}</Row>
          {p.halfSha ? (
            <Row term="Fingerprint">
              <span className="text-[13px] break-all text-text-secondary tabular-nums">{p.halfSha}</span>
              <span className="block text-[13px] text-muted-foreground">SHA-256 of the half-size render the timelapse ends on</span>
            </Row>
          ) : null}
        </dl>
      </section>

      {others.length ? (
        <section aria-labelledby="series" className="space-y-4">
          <h2 id="series" className="font-serif text-[26px] leading-tight text-foreground">
            The series
          </h2>
          <p className="measure text-[15px] text-text-secondary">
            Every canvas he has begun of this motif, in this light, this month, in the order he began them. He goes back to one when the same
            light comes round again.
          </p>
          <ol className="space-y-2 text-[15px]">
            {p.siblings.map((s) => (
              <li key={s.id}>
                {s.id === p.id ? (
                  <span className="text-foreground">
                    <NumberedTitle p={s} /> (this painting)
                  </span>
                ) : s.status === "finished" || s.status === "abandoned" ? (
                  <Link className="prose-link" href={`/p/${s.id}`}>
                    <NumberedTitle p={s} />
                  </Link>
                ) : (
                  <span className="text-text-secondary">
                    <NumberedTitle p={s} />
                  </span>
                )}
                <span className="text-muted-foreground">
                  ,{" "}
                  {s.status === "in_progress"
                      ? "still on the easel"
                      : s.status === "destroyed"
                        ? "scraped down"
                        : `${s.status === "abandoned" ? "abandoned" : "finished"}${s.endedDay ? ` ${hisDay(s.endedDay)}` : ""}`}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <ShareButton title={p.title} text={shareText(p)} url={`${SITE_URL}/p/${p.id}`} />
    </article>
  )
}
