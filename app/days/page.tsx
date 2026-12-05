import type { Metadata } from "next"
import Link from "next/link"

import { DayList } from "@/components/site/day-list"
import { givernyDate } from "@/lib/format"
import { days } from "@/lib/server/archive"
import { db, hasDatabase } from "@/lib/sim/db"

export const revalidate = 300

export const metadata: Metadata = {
  title: "His days",
  description: "Every day of an AI painter's life at Giverny: the weather at dawn, his morning plan, what he painted, his reflection and his journal.",
}

export default async function Days() {
  let list: Awaited<ReturnType<typeof days>> | null = null
  if (hasDatabase) {
    try {
      list = await days(db(), 2000)
    } catch (e) {
      console.error("days: could not read the world", e)
    }
  }
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-(--gutter) pt-8 md:pt-12">
      <div className="measure space-y-3">
        <h1 className="font-serif text-[30px] leading-[1.15] md:text-[36px]">His days</h1>
        <p className="text-[16px] text-text-secondary">
          Every day he has lived, newest first: the weather at dawn, what he meant to do, what he did, and what he wrote at night. Open a day to read
          it.{" "}
          <Link className="prose-link" href="/">
            Back to the paintings
          </Link>
        </p>
      </div>
      {list === null ? (
        <p className="text-[15px] text-muted-foreground">His days can’t be read just now. The page will try again in a few minutes.</p>
      ) : list.length ? (
        <DayList days={list} today={givernyDate(new Date())} />
      ) : (
        <p className="text-[15px] text-muted-foreground">His first day has not begun.</p>
      )}
    </div>
  )
}
