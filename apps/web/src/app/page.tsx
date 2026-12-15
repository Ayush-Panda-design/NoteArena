import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center px-6 py-16 text-center">
      <span className="mb-4 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium tracking-wide text-indigo-300 uppercase">
        NoteArena · Live Study Quizzes
      </span>
      <h1 className="text-4xl font-bold tracking-tight text-white sm:text-6xl">
        NoteArena
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-slate-300">
        Turn your PDFs, DOCX, TXT, and CSV study materials into live
        multiplayer quizzes—with every question citing its exact source file and
        page.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/dashboard"
          className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500"
        >
          Host Dashboard
        </Link>
        <Link
          href="/login"
          className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-800"
        >
          Sign in
        </Link>
        <Link
          href="/signup"
          className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-800"
        >
          Create account
        </Link>
      </div>
      <div className="mt-10 grid w-full max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-left">
          <h2 className="text-base font-semibold text-white">Host a Quiz</h2>
          <p className="mt-1 text-sm text-slate-400">
            Sign in, upload study material, and launch a 6-character room code
            for your friends.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-left">
          <h2 className="text-base font-semibold text-white">Join a Room</h2>
          <p className="mt-1 text-sm text-slate-400">
            Join with just a nickname and compete on timed rounds with live
            leaderboards.
          </p>
        </div>
      </div>
    </main>
  );
}
