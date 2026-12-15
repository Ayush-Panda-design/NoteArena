"use client";

import type { Difficulty } from "@notearena/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { trpcMutation, trpcQuery } from "@/lib/api";

interface DocRow {
  id: string;
  filename: string;
  status: string;
  pageCount: number;
}

export default function NewQuizPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [questionCount, setQuestionCount] = useState(10);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [topic, setTopic] = useState("");
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    trpcQuery<DocRow[]>("documents.list")
      .then((list) => setDocs(list.filter((d) => d.status === "ready")))
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load docs"),
      )
      .finally(() => setLoading(false));
  }, []);

  function toggleDoc(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedIds.length === 0) {
      setError("Select at least one ready document.");
      return;
    }

    setError(null);
    setGenerating(true);
    try {
      const result = await trpcMutation<{ quizSetId: string }>(
        "quiz.generate",
        {
          title: title.trim() || "Study Quiz",
          documentIds: selectedIds,
          questionCount,
          difficulty,
          ...(topic.trim() ? { topic: topic.trim() } : {}),
        },
      );
      router.push(`/quiz/${result.quizSetId}`);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to start generation",
      );
      setGenerating(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Build AI Quiz</h1>
        <Link href="/dashboard" className="text-sm text-indigo-400 hover:underline">
          Back to dashboard
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
      >
        <div>
          <label
            htmlFor="quiz-title"
            className="block text-sm font-medium text-slate-300"
          >
            Quiz Title
          </label>
          <input
            id="quiz-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Cell Biology Midterm Prep"
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <span className="block text-sm font-medium text-slate-300">
            Select Ready Documents
          </span>
          {loading ? (
            <p className="mt-2 text-sm text-slate-400">Loading documents...</p>
          ) : docs.length === 0 ? (
            <p className="mt-2 text-sm text-amber-300">
              No ready documents found. Upload and wait for ingestion on the
              dashboard first.
            </p>
          ) : (
            <div className="mt-2 space-y-2">
              {docs.map((doc) => (
                <label
                  key={doc.id}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm"
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(doc.id)}
                      onChange={() => toggleDoc(doc.id)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <span className="text-white">{doc.filename}</span>
                  </span>
                  <span className="text-xs text-slate-400">
                    {doc.pageCount} pages
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="question-count"
              className="block text-sm font-medium text-slate-300"
            >
              Questions (5–30)
            </label>
            <input
              id="question-count"
              type="number"
              min={5}
              max={30}
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="difficulty"
              className="block text-sm font-medium text-slate-300"
            >
              Difficulty
            </label>
            <select
              id="difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="topic"
            className="block text-sm font-medium text-slate-300"
          >
            Topic Focus (optional)
          </label>
          <input
            id="topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Oxidative phosphorylation"
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={generating || docs.length === 0}
          className="w-full rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
        >
          {generating ? "Queuing AI Generation..." : "Generate Quiz"}
        </button>
      </form>
    </main>
  );
}
