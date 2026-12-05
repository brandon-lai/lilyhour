import type { Metadata } from "next"
import Link from "next/link"

import { buttonVariants } from "@/components/ui/button"

export const metadata: Metadata = {
  title: "No such place",
  description: "This address is not a place in his world or a painting in the archive.",
}

export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-(--gutter) pt-12 md:pt-20">
      <h1 className="font-serif text-[clamp(2rem,1.2rem+3vw,3rem)] leading-[1.1] text-foreground">There is no such place in his world</h1>
      <p className="measure text-[17px] text-text-secondary">
        His world has two places, the house and the water garden, and every painting he has finished or given up hangs in the archive. This
        address is neither.
      </p>
      <Link href="/" className={buttonVariants()}>
        Back to the archive
      </Link>
    </div>
  )
}
