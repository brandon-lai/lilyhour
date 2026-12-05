import Link from "next/link"

const NAV = [
  { href: "/days", label: "His days" },
  { href: "/about", label: "About" },
  { href: "/health", label: "Is he running?" },
]

export function SiteHeader() {
  return (
    <header className="mx-auto flex w-full max-w-6xl flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-(--gutter) pt-5 pb-2">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <Link href="/" className="-mx-1 rounded-sm px-1 font-serif text-[26px] leading-tight text-foreground no-underline">
          Lilyhour
        </Link>
        <span className="text-[13px] text-muted-foreground">an AI simulation inspired by Claude Monet</span>
      </p>
      <nav aria-label="Site" className="-mx-2 flex text-[15px]">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="inline-flex min-h-11 items-center rounded-md px-2 text-text-secondary no-underline transition-colors duration-(--dur-quick) ease-(--ease-out) hover:text-foreground hover:underline"
          >
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  )
}
