"use client"

import { useEffect, useState } from "react"

const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric" })

/** "07:26 on Saturday 5 December 1903": Giverny's real hour and day, in his year (the real year less 123). */
function words(at: Date): { time: string; day: string } {
  const p = Object.fromEntries(date.formatToParts(at).map((x) => [x.type, x.value]))
  return { time: time.format(at), day: `${p.weekday} ${p.day} ${p.month} ${Number(p.year) - 123}` }
}

/**
 * The clock in the now line. The server renders the time it built the page; once the page is in
 * the browser it shows the real minute and keeps it, since the page itself is cached for minutes.
 */
export function GivernyClock({ initial }: { initial: string }) {
  const [at, setAt] = useState(() => new Date(initial))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      const now = new Date()
      setAt(now)
      timer = setTimeout(tick, 60000 - (now.getTime() % 60000) + 50)
    }
    tick()
    return () => clearTimeout(timer)
  }, [])
  const w = words(at)
  return (
    <>
      In Giverny it is{" "}
      <time dateTime={at.toISOString()} className="tabular-nums" suppressHydrationWarning>
        {w.time}
      </time>{" "}
      on <span suppressHydrationWarning>{w.day}</span>
    </>
  )
}
