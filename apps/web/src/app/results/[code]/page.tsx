"use client";

import type { QuestionOptions } from "@notearena/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { trpcQuery } from "@/lib/api";

interface ReviewPlayer {
  id: string;
  nickname: string;
  finalScore: number;
  finalRank: number | null;
}

interface ReviewQuestion {
  id: string;
  text: string;
  options: QuestionOptions;
  correctIndex: number;
  explanation: string;
  sourceFilename: string;
  sourcePage: number;
  sourceQuote: string;
}

interface GameReviewResponse {
  game: { id: string; roomCode: string };
  players: ReviewPlayer[];
  questions: ReviewQuestion[];
}

export default function ResultsPage() {
  const params = useParams<{ code: string }>();
  const roomCode = params.code.toUpperCase();

  const [review, setReview] = useState<GameReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    trpcQuery<GameReviewResponse>("games.getReview", { roomCode })
      .then(setReview)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load results"),
      )
      .finally(() => setLoading(false));
  }, [roomCode]);

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-16 text-center text-slate-300">
        Loading final results...
      </main>
    );
  }

  if (!review) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-16 text-center">
        <p className="text-rose-300">{error ?? "Results not found."}</p>
        <Link
          href="/"
          className="mt-4 inline-block text-sm text-indigo-400 hover:underline"
        >
          Back to Home
        </Link>
      </main>
    );
  }

  const first = review.players[0];
  const second = review.players[1];
  const third = review.players[2];

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-indigo-400 uppercase">
            Room {roomCode} · Final Results
          </span>
          <h1 className="mt-1 text-3xl font-black text-white">Podium</h1>
        </div>
        <div className="flex gap-3">
          <Link
            href="/join"
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-white"
          >
            Join Another
          </Link>
          <Link
            href="/dashboard"
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Host Dashboard
          </Link>
        </div>
      </header>

      <section className="mt-8 grid grid-cols-3 items-end gap-3 text-center">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs font-bold text-slate-400">2nd</p>
          <p className="mt-1 truncate text-base font-bold text-white">
            {second?.nickname ?? "—"}
          </p>
          <p className="text-sm font-semibold text-indigo-300 tabular-nums">
            {second ? `${second.finalScore} pts` : ""}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-6">
          <p className="text-xs font-extrabold text-amber-300 uppercase">
            1st Place
          </p>
          <p className="mt-1 truncate text-xl font-black text-white">
            {first?.nickname ?? "—"}
          </p>
          <p className="text-base font-bold text-amber-200 tabular-nums">
            {first ? `${first.finalScore} pts` : ""}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs font-bold text-slate-400">3rd</p>
          <p className="mt-1 truncate text-base font-bold text-white">
            {third?.nickname ?? "—"}
          </p>
          <p className="text-sm font-semibold text-indigo-300 tabular-nums">
            {third ? `${third.finalScore} pts` : ""}
          </p>
        </div>
      </section>

      <section className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <h2 className="text-lg font-bold text-white">Final Standings</h2>
        <ol className="mt-4 space-y-2">
          {review.players.map((p, idx) => (
            <li
              key={p.id}
              className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm"
            >
              <span className="font-semibold text-white">
                #{p.finalRank ?? idx + 1} {p.nickname}
              </span>
              <span className="font-bold text-indigo-300 tabular-nums">
                {p.finalScore} pts
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-bold text-white">
          Question Review &amp; Source Citations
        </h2>
        <ol className="mt-4 space-y-4">
          {review.questions.map((q, idx) => (
            <li
              key={q.id}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <p className="text-base font-bold text-white">
                {idx + 1}. {q.text}
              </p>
              <p className="mt-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-200">
                Correct Answer: {q.options[q.correctIndex]}
              </p>
              <p className="mt-2 text-sm text-slate-300">{q.explanation}</p>
              <p className="mt-2 text-xs font-semibold text-indigo-300">
                source: {q.sourceFilename}, p.{q.sourcePage}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
