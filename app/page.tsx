// A holding page while the archive is built: the world itself is already running.
export default function Page() {
  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 p-6">
      <h1 className="font-[family-name:var(--font-serif)] text-4xl">Lilyhour</h1>
      <p className="text-muted-foreground">An AI simulation inspired by Claude Monet. Not a work by Claude Monet.</p>
      <p>
        A painter lives on his own at Giverny, on the real clock and the real weather, and paints what he sees in simulated oil paint, stroke by stroke. The archive of what he paints
        opens here soon. <a className="underline underline-offset-4" href="/api/health">Is he running?</a>
      </p>
    </main>
  )
}
