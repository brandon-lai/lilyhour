/* eslint-disable @next/next/no-img-element -- paintings come from our own immutable routes at their real sizes; the image optimiser would re-encode them and spend the Hobby plan's transform quota */
import Link from "next/link"

import type { PaintingCard } from "@/lib/server/archive"
import { duration, hisDay, plural } from "@/lib/format"
import { cn } from "@/lib/utils"

// A title names the series (motif, month, light), so every canvas in a series shares it; the
// number is what tells them apart: "Lilies, November mist, 6 of 9".
export function numbered(p: Pick<PaintingCard, "title" | "n" | "of">): string {
  return p.of > 1 ? `${p.title}, ${p.n}\u00a0of\u00a0${p.of}` : p.title
}

// "2 of 2" never splits across lines; a lone "2" under a title reads as a stray mark
export function NumberedTitle({ p }: { p: Pick<PaintingCard, "title" | "n" | "of"> }) {
  if (p.of <= 1) return p.title
  return (
    <>
      {p.title}, <span className="whitespace-nowrap">{p.n} of {p.of}</span>
    </>
  )
}

export function endedLine(p: Pick<PaintingCard, "status" | "endedDay">): string {
  return `${p.status === "abandoned" ? "Abandoned" : "Finished"} ${hisDay(p.endedDay)}`
}

export function livedNote(p: Pick<PaintingCard, "lived" | "status">): string | null {
  if (p.lived === "rehearsal") return "Painted in the rehearsal"
  if (p.lived === "part") return p.status === "abandoned" ? "Begun in the rehearsal, abandoned after he went live" : "Begun in the rehearsal, finished live"
  return null
}

export function altText(p: Pick<PaintingCard, "title" | "status">): string {
  return `“${p.title}”, ${p.status === "abandoned" ? "an abandoned" : "an"} oil painting by Lilyhour, an AI simulation inspired by Claude Monet. Not a work by Claude Monet.`
}

export function PaintingFigure({ p, size = "hang", priority = false }: { p: PaintingCard; size?: "hang" | "lead"; priority?: boolean }) {
  const lead = size === "lead"
  const note = livedNote(p)
  return (
    <figure className={cn("group/painting min-w-0", lead && "grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)] lg:items-end lg:gap-8")}>
      <Link href={`/p/${p.id}`} className="canvas-on-wall block focus-visible:outline-offset-4" aria-label={numbered(p)}>
        <img
          src={lead ? `/p/${p.id}/image` : `/p/${p.id}/thumb`}
          srcSet={lead ? `/p/${p.id}/thumb 512w, /p/${p.id}/image ${p.width}w` : `/p/${p.id}/thumb 512w, /p/${p.id}/image ${p.width}w`}
          sizes={lead ? "(min-width: 1024px) 70vw, 100vw" : "(min-width: 1024px) 360px, (min-width: 768px) 45vw, 100vw"}
          width={p.width}
          height={p.height}
          alt={altText(p)}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          className="block h-auto w-full"
        />
      </Link>
      <figcaption className={cn("mt-3 min-w-0", lead && "lg:mt-0 lg:pb-1")}>
        <p className={cn("font-serif text-balance", lead ? "text-[26px] leading-tight md:text-[30px]" : "text-[19px] leading-snug")}>
          <Link href={`/p/${p.id}`} className="text-foreground no-underline hover:underline" tabIndex={-1}>
            <NumberedTitle p={p} />
          </Link>
        </p>
        <p className="mt-1 text-[14px] text-text-secondary">
          {endedLine(p)} after {plural(p.sittings, "sitting")}
          {lead ? <>, {duration(p.minutes)} at the easel</> : null}
        </p>
        {note ? <p className="text-[14px] text-muted-foreground">{note}</p> : null}
        {lead && p.intentText ? (
          <blockquote className="mt-4 border-l border-border pl-4 font-serif text-[19px] leading-snug text-text-secondary">“{p.intentText}”</blockquote>
        ) : null}
      </figcaption>
    </figure>
  )
}
