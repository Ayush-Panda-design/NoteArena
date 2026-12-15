import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center px-6 py-16 text-center">
      <span className="mb-4 rounded-full border border-indigo-500/40 bg-indigo-500/10 px-4 py-1 text-xs font-semibold tracking-wider text-indigo-300 uppercase">
        Live Multiplayer Study Arena
      </span>
      <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-6xl">
        Turn Your Notes Into a{" "}
        <span className="text-indigo-400">Live Game Show</span>
      </h1>
      <p className="mt-5 max-w-2xl text-base text-slate-300 sm:text-lg">
        Upload PDFs, DOCX, TXT, or CSV study material. NoteArena generates
        page-cited MCQs, runs synced timed rounds with live leaderboards, and
        reviews every answer with its exact source page.
      </p>

      <div className="mt-8 flex w-full max-w-md flex-col gap-3 sm:flex-row sm:justify-center">
        <Link
          href="/dashboard"
          className="rounded-xl bg-indigo-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400"
        >
          Host a game
        </Link>
        <Link
          href="/join"
          className="rounded-xl border border-slate-700 bg-[var(--surface)] px-6 py-3.5 text-sm font-bold text-white transition hover:bg-[var(--surface-elevated)] focus:outline-none focus:ring-2 focus:ring-indigo-400"
        >
          Join with code
        </Link>
      </div>

      <div className="mt-12 grid w-full max-w-3xl grid-cols-1 gap-4 text-left sm:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <p className="text-xs font-semibold text-indigo-400 uppercase">
            1. Upload
          </p>
          <h2 className="mt-1 text-base font-bold text-white">
            Your Study Material
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            PDF, DOCX, TXT, or CSV/XLSX parsed with exact page &amp; section
            citations.
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <p className="text-xs font-semibold text-emerald-400 uppercase">
            2. Compete
          </p>
          <h2 className="mt-1 text-base font-bold text-white">
            6-Char Room Code
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Friends join on their phones with just a nickname—no account
            required.
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <p className="text-xs font-semibold text-amber-400 uppercase">
            3. Review
          </p>
          <h2 className="mt-1 text-base font-bold text-white">
            Source-Cited Answers
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Every question links back to the exact source file and page it came
            from.
          </p>
        </div>
      </div>
    </main>
  );
}
