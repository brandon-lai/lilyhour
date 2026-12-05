import Link from "next/link"

import { REPO_URL } from "@/lib/site"

export function SiteFooter() {
  return (
    <footer className="mx-auto mt-(--section) w-full max-w-6xl px-(--gutter) pb-10 text-[14px] text-muted-foreground">
      <div className="grid gap-4 border-t border-border pt-6 md:grid-cols-[1fr_auto] md:gap-10">
        <div className="measure space-y-2">
          <p>
            Lilyhour is an AI simulation inspired by Claude Monet. Nothing here is a work by Claude Monet, and nothing a visitor does
            changes what he does.
          </p>
          <p>
            Weather data by{" "}
            <a className="prose-link" href="https://open-meteo.com/">
              Open-Meteo.com
            </a>
            , licensed under{" "}
            <a className="prose-link" href="https://creativecommons.org/licenses/by/4.0/">
              CC&nbsp;BY&nbsp;4.0
            </a>
            .
          </p>
        </div>
        <ul className="-my-2 flex flex-wrap gap-x-4 md:flex-col md:items-end md:gap-0">
          <li>
            <Link className="inline-flex min-h-11 items-center hover:text-foreground hover:underline" href="/health">
              Is he running?
            </Link>
          </li>
          <li>
            <Link className="inline-flex min-h-11 items-center hover:text-foreground hover:underline" href="/about">
              About and credits
            </Link>
          </li>
          <li>
            <a className="inline-flex min-h-11 items-center hover:text-foreground hover:underline" href={REPO_URL}>
              Source on GitHub
            </a>
          </li>
        </ul>
      </div>
    </footer>
  )
}
