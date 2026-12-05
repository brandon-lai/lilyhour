import type { Metadata } from "next"
import localFont from "next/font/local"

import "./globals.css"

const spectral = localFont({ src: "./fonts/Spectral-Regular-latin.woff2", weight: "400", style: "normal", variable: "--font-serif", display: "swap" })
const atkinson = localFont({ src: "./fonts/AtkinsonHyperlegibleNext-wght-latin.woff2", weight: "200 800", variable: "--font-sans", display: "swap" })

export const metadata: Metadata = {
  title: "Lilyhour",
  description:
    "An AI simulation inspired by Claude Monet: a painter who lives on his own at Giverny on the real clock and the real weather, and paints what he sees, stroke by stroke.",
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`dark antialiased ${spectral.variable} ${atkinson.variable}`}>
      <body className="font-sans">{children}</body>
    </html>
  )
}
