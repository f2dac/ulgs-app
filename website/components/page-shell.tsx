export function PageShell({ title, kicker, children }: { title: React.ReactNode; kicker?: string; children: React.ReactNode }) {
  return (
    <main className="relative min-h-[100svh] px-4 pb-24 pt-32">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[60vh] bg-[radial-gradient(60%_60%_at_70%_0%,#ffb54722,transparent),radial-gradient(50%_50%_at_10%_10%,#3ef2c81a,transparent)]" />
      <div className="mx-auto max-w-5xl">
        {kicker && <p className="mb-3 font-mono text-xs uppercase tracking-[0.25em] text-mute">{kicker}</p>}
        <h1 className="font-display text-[clamp(2rem,5vw,3.6rem)] font-black leading-none tracking-tight">{title}</h1>
        <div className="mt-10">{children}</div>
      </div>
    </main>
  );
}
