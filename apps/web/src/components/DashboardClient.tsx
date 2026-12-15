"use client";

import type { DocumentProgressEvent } from "@notearena/shared";
import Link from "next/link";
import { type ChangeEvent, useCallback, useEffect, useState } from "react";
import { LogoutButton } from "@/components/LogoutButton";
import { API_URL, trpcMutation, trpcQuery, uploadStudyFile } from "@/lib/api";

interface DocRow {
  id: string;
  filename: string;
  mimeType: string;
  status: "pending" | "processing" | "ready" | "failed";
  pageCount: number;
  createdAt: string;
}

interface QuizSetRow {
  id: string;
  title: string;
  difficulty: string;
  createdAt: string;
}

interface UploadProgressItem {
  documentId: string;
  filename: string;
  stage: string;
  status: string;
  error?: string | null;
}

const STATUS_BADGE: Record<DocRow["status"], string> = {
  pending: "border-slate-600 bg-slate-800 text-slate-300",
  processing: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  ready: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  failed: "border-rose-500/40 bg-rose-500/10 text-rose-300",
};

export function DashboardClient({
  userName,
  userEmail,
}: {
  userName: string;
  userEmail: string;
}) {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [quizzes, setQuizzes] = useState<QuizSetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<
    Record<string, UploadProgressItem>
  >({});

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [docList, quizList] = await Promise.all([
        trpcQuery<DocRow[]>("documents.list"),
        trpcQuery<QuizSetRow[]>("quiz.list"),
      ]);
      setDocs(docList);
      setQuizzes(quizList);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Poll document list while any document is still pending or processing
  useEffect(() => {
    const hasActive = docs.some(
      (d) => d.status === "pending" || d.status === "processing",
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      void loadData();
    }, 3000);
    return () => clearInterval(timer);
  }, [docs, loadData]);

  function subscribeProgress(documentId: string, filename: string) {
    setProgressMap((prev) => ({
      ...prev,
      [documentId]: {
        documentId,
        filename,
        stage: "queued",
        status: "pending",
      },
    }));

    const es = new EventSource(
      `${API_URL}/api/documents/${documentId}/progress`,
      { withCredentials: true },
    );

    es.onmessage = (msg) => {
      try {
        const evt = JSON.parse(msg.data) as DocumentProgressEvent;
        setProgressMap((prev) => ({
          ...prev,
          [documentId]: {
            documentId,
            filename,
            stage: evt.stage,
            status: evt.status,
            error: evt.error ?? null,
          },
        }));
        if (evt.status === "ready" || evt.status === "failed") {
          es.close();
          void loadData();
        }
      } catch {
        // Ignore malformed SSE frame
      }
    };

    es.onerror = () => {
      es.close();
    };
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setError(null);
    for (const file of Array.from(files)) {
      try {
        const uploaded = await uploadStudyFile(file);
        subscribeProgress(uploaded.documentId, uploaded.filename);
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : `Failed to upload ${file.name}`,
        );
      }
    }
    event.target.value = "";
    await loadData();
  }

  async function handleDeleteDoc(id: string) {
    try {
      await trpcMutation("documents.delete", { id });
      setDocs((prev) => prev.filter((d) => d.id !== id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete");
    }
  }

  const activeUploads = Object.values(progressMap).filter(
    (p) => p.status !== "ready" && p.status !== "failed",
  );

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Host Dashboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            {userName} · {userEmail}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/quiz/new"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500"
          >
            + Build Quiz
          </Link>
          <LogoutButton />
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {error}
        </div>
      )}

      <section className="mt-8 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center">
        <h2 className="text-base font-semibold text-white">
          Upload Study Material
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Supported: PDF, DOCX, TXT, CSV, XLSX
        </p>
        <label className="mt-4 inline-flex cursor-pointer items-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 focus-within:ring-2 focus-within:ring-indigo-400">
          <span>Choose files</span>
          <input
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.csv,.xlsx"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>

        {activeUploads.length > 0 && (
          <div className="mt-6 space-y-2 text-left">
            {activeUploads.map((item) => (
              <div
                key={item.documentId}
                className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-4 py-2.5 text-sm"
              >
                <span className="truncate font-medium text-white">
                  {item.filename}
                </span>
                <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-xs font-semibold text-indigo-300 uppercase">
                  {item.stage}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-bold text-white">Your Documents</h2>
        {loading ? (
          <p className="mt-3 text-sm text-slate-400">Loading documents...</p>
        ) : docs.length === 0 ? (
          <p className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-slate-400">
            No documents uploaded yet. Upload a PDF or DOCX above to get started.
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {docs.map((doc) => (
              <li
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {doc.filename}
                  </p>
                  <p className="text-xs text-slate-400">
                    {doc.pageCount > 0 ? `${doc.pageCount} pages` : "Pending"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase ${STATUS_BADGE[doc.status]}`}
                  >
                    {doc.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteDoc(doc.id)}
                    className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-bold text-white">Your Quiz Sets</h2>
        {quizzes.length === 0 ? (
          <p className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-slate-400">
            No quiz sets yet. Click &ldquo;+ Build Quiz&rdquo; once a document is
            ready.
          </p>
        ) : (
          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {quizzes.map((quiz) => (
              <li
                key={quiz.id}
                className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div>
                  <p className="font-semibold text-white">{quiz.title}</p>
                  <p className="text-xs text-slate-400 uppercase">
                    {quiz.difficulty}
                  </p>
                </div>
                <Link
                  href={`/quiz/${quiz.id}`}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700"
                >
                  Review &amp; Host
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
