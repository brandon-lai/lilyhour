// Where the site lives, for absolute URLs in metadata (og:image, canonical links).
export const SITE_URL = process.env.SITE_URL
  ? process.env.SITE_URL
  : process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : `http://localhost:${process.env.PORT ?? 3000}`

export const SITE_NAME = "Lilyhour"

export const SITE_DESCRIPTION =
  "An AI simulation inspired by Claude Monet. He lives on his own at Giverny on the real clock and the real weather, decides for himself when and what to paint, and paints it stroke by stroke in simulated oil. Every painting, its day, and a replay of it being painted."

export const REPO_URL = "https://github.com/brandon-lai/lilyhour"
