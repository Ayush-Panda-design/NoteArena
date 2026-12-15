"use client";

import { GuestNicknameSchema, RoomCodeSchema } from "@notearena/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useState } from "react";

function JoinFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCode = searchParams.get("code")?.toUpperCase() ?? "";

  const [roomCode, setRoomCode] = useState(initialCode);
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const codeResult = RoomCodeSchema.safeParse(roomCode);
    if (!codeResult.success) {
      setError("Enter a valid 6-character room code.");
      return;
    }

    const nickResult = GuestNicknameSchema.safeParse(nickname);
    if (!nickResult.success) {
      setError("Enter a nickname (1–32 characters).");
      return;
    }

    sessionStorage.setItem(
      `notearena:nick:${codeResult.data}`,
      nickResult.data,
    );
    router.push(`/play/${codeResult.data}`);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-7 shadow-2xl">
        <Link
          href="/"
          className="text-xs font-medium text-indigo-400 hover:underline"
        >
          ← NoteArena Home
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-white">
          Join a Live Quiz
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Enter the 6-character code from your host&apos;s screen.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="room-code"
              className="block text-sm font-medium text-slate-300"
            >
              Room Code
            </label>
            <input
              id="room-code"
              type="text"
              inputMode="text"
              maxLength={6}
              required
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="ABC234"
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-center text-2xl font-extrabold tracking-[0.25em] text-white uppercase focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="nickname"
              className="block text-sm font-medium text-slate-300"
            >
              Nickname
            </label>
            <input
              id="nickname"
              type="text"
              maxLength={32}
              required
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Your display name"
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-base text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-xl bg-indigo-600 px-5 py-3.5 text-base font-bold text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400"
          >
            Join Room
          </button>
        </form>
      </div>
    </main>
  );
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen max-w-md items-center justify-center text-slate-400">
          Loading...
        </main>
      }
    >
      <JoinFormInner />
    </Suspense>
  );
}
