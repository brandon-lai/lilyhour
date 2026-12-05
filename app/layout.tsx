import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"

import { SiteFooter } from "@/components/site/site-footer"
import { SiteHeader } from "@/components/site/site-header"
import { role } from "@/lib/design"
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site"

import "./globals.css"

const spectral = localFont({ src: "./fonts/Spectral-Regular-latin.woff2", weight: "400", style: "normal", variable: "--font-spectral", display: "swap" })
const atkinson = localFont({ src: "./fonts/AtkinsonHyperlegibleNext-wght-latin.woff2", weight: "200 800", variable: "--font-atkinson", display: "swap" })

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: an AI painter on Giverny's real clock`, template: `%s – ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_GB" },
  twitter: { card: "summary_large_image" },
  formatDetection: { telephone: false, address: false, email: false },
}

export const viewport: Viewport = {
  themeColor: role.wall,
  colorScheme: "dark",
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB" className={`${spectral.variable} ${atkinson.variable}`}>
      <body className="flex min-h-dvh flex-col font-sans">
        <a
          href="#main"
          className="fixed top-3 left-3 z-50 inline-flex min-h-11 -translate-y-[200%] items-center rounded-md bg-primary px-4 font-medium text-primary-foreground focus-visible:translate-y-0"
        >
          Skip to the content
        </a>
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  )
}
