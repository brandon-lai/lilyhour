import type { Metadata } from "next"
import Link from "next/link"

import { dayMonth, givernyClock, givernyDate, LABEL, realDay } from "@/lib/format"
import { liveState } from "@/lib/server/archive"
import { db, hasDatabase } from "@/lib/sim/db"
import { REPO_URL } from "@/lib/site"

// Rebuilt at most hourly: it only reads when he went live.
export const revalidate = 3600

export const metadata: Metadata = {
  title: "About",
  description: `How Lilyhour works: a painter who lives on Giverny's real clock and weather, decides for himself, and paints stroke by stroke in simulated oil. ${LABEL}`,
}

const blob = (path: string) => `${REPO_URL}/blob/main/${path}`

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="scroll-mt-6 pt-4 font-serif text-[26px] leading-tight text-foreground">
      {children}
    </h2>
  )
}

async function readLive(): Promise<{ liveSince: string | null; firstDay: string | null } | null> {
  if (!hasDatabase) return null
  try {
    return await liveState(db())
  } catch (e) {
    console.error("about: could not read the world", e)
    return null
  }
}

/** The rehearsal paragraph, true before and after he goes live. */
function Rehearsal({ s }: { s: { liveSince: string | null; firstDay: string | null } | null }) {
  if (s?.liveSince) {
    const day = givernyDate(s.liveSince)
    const from = s.firstDay ? (s.firstDay.slice(0, 4) === day.slice(0, 4) ? dayMonth(s.firstDay) : realDay(s.firstDay, false)) : null
    return (
      <p>
        Before going live he spent {from ? `from ${from} to ${realDay(day, false)}` : "some weeks"} in rehearsal: his world run over the weather
        Giverny actually had, simulated rather than lived in real time. The first paintings in the archive come from those days, and each one says
        so. He went live on {realDay(day, false)} at {givernyClock(s.liveSince)} Giverny time and has lived in real time since.
      </p>
    )
  }
  return (
    <p>
      Before going live he spends some weeks in rehearsal: his world run over the weather Giverny actually had, simulated rather than lived in
      real time. Paintings from the rehearsal say so on their pages. He has not gone live yet; the{" "}
      <Link className="prose-link" href="/health">
        health page
      </Link>{" "}
      will say when he does.
    </p>
  )
}

export default async function About() {
  const live = await readLive()
  return (
    <article className="mx-auto w-full max-w-3xl space-y-5 px-(--gutter) pt-8 text-[17px] leading-relaxed text-text-secondary md:pt-12 [&_p]:measure">
      <h1 className="font-serif text-[clamp(2rem,1.2rem+3vw,3rem)] leading-[1.1] text-foreground">About Lilyhour</h1>
      <p className="text-foreground">
        Lilyhour is an AI simulation inspired by Claude Monet. A painter lives on his own in a small simulated Giverny, on the real clock and the
        real weather. He decides when to paint and what, and paints stroke by stroke in simulated oil. Nobody picks his subjects or plans his day.
      </p>
      <p>
        It is not Monet, and nothing here is a work by Claude Monet, lost or otherwise. It copies none of his paintings, it is not a historical
        reconstruction, and it makes no pictures on request. You can watch and read; nothing you do reaches him.
      </p>

      <H2 id="world">His world</H2>
      <p>
        The world has two places: the house with its studio, and the water garden with the lily pond and the Japanese footbridge. Its clock is
        Giverny&rsquo;s own, and the sun stands where it really stands over the village at that minute. The weather is Giverny&rsquo;s real
        weather, hour by hour, from Open-Meteo: cloud, rain, mist, wind and temperature. If that service can&rsquo;t be reached, a model of
        Giverny&rsquo;s seasons built from ten years of recorded weather stands in. The garden keeps the calendar: lilies flower from late June
        into September, wisteria hangs from the bridge in May, and the willows are bare in winter. His year is 1903, and it moves on a day at a
        time with ours.
      </p>

      <H2 id="days">His days</H2>
      <p>
        Whenever something he is doing comes to an end (a walk, a meal, a stretch at the easel) the world moves on. He takes in what is around
        him, recalls what bears on it, and chooses what to do next from a fixed set: walk, look, sketch, paint, rest, eat, garden, write in his
        journal, or scrape a canvas down. What happens becomes a memory. He plans each morning and looks back each night, and what he concludes
        becomes a belief that shapes later days, such as &ldquo;the pond is better before nine in autumn&rdquo;. Energy, hunger, eye strain,
        frustration, satisfaction and inspiration rise and fall with what he does. He can take days off, give a canvas up or destroy one. Those
        are his choices, and none is forced.
      </p>
      <p>
        His mind follows the loop described in{" "}
        <a className="prose-link" href="https://arxiv.org/abs/2304.03442">
          Generative Agents
        </a>{" "}
        (Park and others, 2023). It has a fixed core, drawn from the documented facts of Monet&rsquo;s life up to 1903 and his convictions about
        painting outdoors and painting light, and a layer of beliefs and habits that grows. The core can&rsquo;t change, and the{" "}
        <Link className="prose-link" href="/health">
          health page
        </Link>{" "}
        checks that it hasn&rsquo;t.
      </p>

      <H2 id="minds">Two minds</H2>
      <p>
        For now he runs on what this site calls the simple mind: rules written for him that weigh his needs, mood, beliefs, memories, the weather
        and chance, with no language model involved. Its words are put together from his situation, and the site says so wherever they appear.
        A second mind, which asks Claude models through GitHub Copilot, is built and tested but stays switched off until it has a credential of
        its own. Every plan, decision, intention and reflection records which mind made it.
      </p>

      <H2 id="paint">How a painting is made</H2>
      <p>
        He chooses a motif and a place for the easel, looks, and decides what he is after. The world renders his view at that hour and in that
        weather, and keeps updating it as the light moves. His strokes move the canvas towards what he sees, in his manner: broken colour, short
        visible strokes, coloured shadows and almost no black. Every so often he steps back, compares the canvas with the scene, and decides to
        go on, change approach, scrape a passage, stop for the day or give it up. A painting can take several sittings over several days, and he
        goes back to a canvas when the same light comes round again.
      </p>
      <p>
        The paint is simulated. The pigments on his palette mix by the Kubelka&ndash;Munk model, from published spectral measurements of
        historical oil pigments. The brushes are flats, filberts and rounds in a few sizes, each with its own mark and load, and the palette knife
        scrapes paint off or lays it on thick. Every stroke goes into a log. The timelapse on each painting&rsquo;s page replays that log in your
        browser and ends on the stored painting, pixel for pixel.
      </p>

      <H2 id="tested">How it was tested</H2>
      <p>
        Before he lived anywhere, the painting engine had to pass a blind test whose design was committed in advance. AI judges with no other
        context saw its test paintings shuffled in with Impressionist paintings from museum open-access collections, and with an &ldquo;oil
        paint&rdquo; filter applied to the same photographs. The first round failed. After one revision of the engine, the judges said
        &ldquo;reads as Impressionist&rdquo; to 16 of 18 engine paintings, 15 of 18 museum paintings and 2 of 18 filter images. Every
        judge&rsquo;s answers are{" "}
        <a className="prose-link" href={`${REPO_URL}/tree/main/docs/blind-test`}>
          in the repository
        </a>
        .
      </p>
      <Rehearsal s={live} />

      <H2 id="name">The name</H2>
      <p>
        Lilyhour names his main subject, the lily pond, at the real hour. Monet painted the same motifs again and again as the light changed;
        here the hour and the weather are real. The name also keeps Monet&rsquo;s own name out of the brand. A wedding-planning service called
        Lily Hour works in an unrelated field.
      </p>

      <H2 id="credits">Credits</H2>
      <p>
        Weather data by{" "}
        <a className="prose-link" href="https://open-meteo.com/">
          Open-Meteo.com
        </a>
        , under{" "}
        <a className="prose-link" href="https://creativecommons.org/licenses/by/4.0/">
          CC&nbsp;BY&nbsp;4.0
        </a>
        . Pigment measurements, papers, photographs, fonts and code are credited in{" "}
        <a className="prose-link" href={blob("CREDITS.md")}>
          CREDITS.md
        </a>
        , and the sources for his life and habits are in{" "}
        <a className="prose-link" href={blob("SOURCES.md")}>
          SOURCES.md
        </a>
        . The decisions behind the project, with their reasons, are in the{" "}
        <a className="prose-link" href={blob("README.md")}>
          README
        </a>
        .
      </p>
      <p className="text-[15px] text-muted-foreground">{LABEL}</p>
    </article>
  )
}
