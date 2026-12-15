"use client";

import type { QuestionOptions } from "@notearena/shared";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { trpcMutation, trpcQuery } from "@/lib/api";

interface QuizQuestionRow {
  id: string;
  text: string;
  options: QuestionOptions;
  correctIndex: number;
  explanation: string;
  sourcePage: number;
  sourceQuote: string;
}

interface QuizSetDetail {
  id: string;
  title: string;
  difficulty: string;
  documentIds: string[];
  questions: QuizQuestionRow[];
}

export default function QuizReviewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const quizId = params.id;

  const [quiz, setQuiz] = useState<QuizSetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editExplanation, setEditExplanation] = useState("");
  const [hosting, setHosting] = useState(false);

  const loadQuiz = useCallback(async () => {
    try {
      const data = await trpcQuery<QuizSetDetail>("quiz.getById", {
        id: quizId,
      });
      setQuiz(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load quiz");
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    void loadQuiz();
  }, [loadQuiz]);

  // Poll while Inngest finishes generating questions
  useEffect(() => {
    if (!quiz || quiz.questions.length > 0) return;
    const timer = setInterval(() => {
      void loadQuiz();
    }, 2500);
    return () => clearInterval(timer);
  }, [quiz, loadQuiz]);

  async function handleDeleteQuestion(id: string) {
    try {
      await trpcMutation("quiz.deleteQuestion", { id });
      setQuiz((prev) =>
        prev
          ? { ...prev, questions: prev.questions.filter((q) => q.id !== id) }
          : null,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete");
    }
  }

  async function handleSaveEdit(questionId: string) {
    try {
      const updated = await trpcMutation<QuizQuestionRow>(
        "quiz.updateQuestion",
        {
          questionId,
          text: editText,
          explanation: editExplanation,
        },
      );
      setQuiz((prev) =>
        prev
          ? {
              ...prev,
              questions: prev.questions.map((q) =>
                q.id === questionId ? { ...q, ...updated } : q,
              ),
            }
          : null,
      );
      setEditingId(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update");
    }
  }

  async function handleHostGame() {
    if (!quiz) return;
    setHosting(true);
    try {
      const res = await trpcMutation<{ gameId: string; roomCode: string }>(
        "games.create",
        { quizSetId: quiz.id },
      );
      router.push(`/host/${res.roomCode}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create room");
      setHosting(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12 text-slate-300">
        Loading quiz...
      </main>
    );
  }

  if (!quiz) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12 text-rose-300">
        {error ?? "Quiz not found."}
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-6">
        <div>
          <Link
            href="/dashboard"
            className="text-xs font-medium text-indigo-400 hover:underline"
          >
            ← Back to Dashboard
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-white">{quiz.title}</h1>
          <p className="text-sm text-slate-400">
            {quiz.questions.length} questions · {quiz.difficulty}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/quiz/new"
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-[var(--surface-elevated)]"
          >
            Regenerate
          </Link>
          <button
            type="button"
            disabled={quiz.questions.length === 0 || hosting}
            onClick={handleHostGame}
            className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {hosting ? "Creating Room..." : "Host Game"}
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {error}
        </div>
      )}

      {quiz.questions.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <p className="text-base font-semibold text-white">
            Generating cited questions with Gemini...
          </p>
          <p className="mt-1 text-sm text-slate-400">
            This page refreshes automatically as soon as questions are ready.
          </p>
        </div>
      ) : (
        <ol className="mt-8 space-y-4">
          {quiz.questions.map((q, idx) => (
            <li
              key={q.id}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <div className="flex items-start justify-between gap-4">
                <p className="text-base font-semibold text-white">
                  {idx + 1}. {q.text}
                </p>
                <span className="shrink-0 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
                  p. {q.sourcePage}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {q.options.map((opt, optIdx) => (
                  <div
                    key={opt}
                    className={`rounded-lg border px-3 py-2 text-sm ${
                      optIdx === q.correctIndex
                        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200"
                        : "border-[var(--border)] bg-[var(--bg)] text-slate-300"
                    }`}
                  >
                    {opt}
                  </div>
                ))}
              </div>

              {editingId === q.id ? (
                <div className="mt-4 space-y-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
                  <input
                    type="text"
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-white"
                  />
                  <textarea
                    value={editExplanation}
                    onChange={(e) => setEditExplanation(e.target.value)}
                    rows={2}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-white"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(q.id)}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>{q.explanation}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(q.id);
                        setEditText(q.text);
                        setEditExplanation(q.explanation);
                      }}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(q.id)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-rose-300 hover:bg-rose-500/10"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
