"use client" // error boundaries must be client components

import Link from "next/link"
import { useEffect } from "react"

import { Button, buttonVariants } from "@/components/ui/button"

// A page that failed to render, in the world's own words. He carries on whatever the site does:
// the tick runs on its own schedule, so nothing here needs a visitor to put right.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-(--gutter) pt-12 md:pt-20">
      <h1 className="font-serif text-[clamp(2rem,1.2rem+3vw,3rem)] leading-[1.1] text-foreground">This page couldn’t be read just now</h1>
      <p className="measure text-[17px] text-text-secondary">
        Something went wrong while the page was being put together. He carries on regardless; his world doesn’t wait for the site. Try again in a
        moment.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Back to the archive
        </Link>
      </div>
    </div>
  )
}
