"use client";

import {
  type AnswerAckPayload,
  type GamePhase,
  type LeaderboardEntry,
  type LeaderboardUpdatePayload,
  type QuestionRevealPayload,
  type QuestionStartPayload,
  SOCKET_EVENTS,
} from "@notearena/shared";
import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { CountdownRing } from "@/components/CountdownRing";
import { useNoteArenaSocket } from "@/context/SocketContext";

interface RoomStateSnapshot {
  roomCode: string;
  phase: GamePhase;
  question: QuestionStartPayload["question"] | null;
  serverStartTs: number | null;
  durationMs: number;
}

const CHOICE_STYLES = [
  "bg-rose-600 hover:bg-rose-500 border-rose-400/40",
  "bg-blue-600 hover:bg-blue-500 border-blue-400/40",
  "bg-amber-600 hover:bg-amber-500 border-amber-400/40",
  "bg-emerald-600 hover:bg-emerald-500 border-emerald-400/40",
] as const;

export default function PlayRoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const roomCode = params.code.toUpperCase();

  const { status, clockOffsetMs, connectSocket, emitEvent, subscribe } =
    useNoteArenaSocket();

  const [nickname, setNickname] = useState<string | null>(null);
  const [nickInput, setNickInput] = useState("");
  const [phase, setPhase] = useState<GamePhase>("lobby");
  const [activeQuestion, setActiveQuestion] =
    useState<QuestionStartPayload | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [answerLocked, setAnswerLocked] = useState(false);
  const [reveal, setReveal] = useState<QuestionRevealPayload | null>(null);
  const [leaderboard, setLeaderboard] =
    useState<LeaderboardUpdatePayload | null>(null);
  const [kicked, setKicked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem(`notearena:nick:${roomCode}`);
    if (saved) {
      setNickname(saved);
    }
  }, [roomCode]);

  useEffect(() => {
    if (!nickname) return;

    const socket = connectSocket(nickname);
    const join = () => {
      socket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode, nickname });
    };
    if (socket.connected) {
      join();
    } else {
      socket.once("connect", join);
    }

    const unsubs = [
      subscribe<RoomStateSnapshot>(SOCKET_EVENTS.ROOM_STATE, (snap) => {
        setPhase(snap.phase);
        if (snap.phase === "question_active" && snap.question && snap.serverStartTs) {
          setActiveQuestion({
            questionIndex: 0,
            totalQuestions: 1,
            question: snap.question,
            serverStartTs: snap.serverStartTs,
            durationMs: snap.durationMs,
          });
        }
      }),
      subscribe(SOCKET_EVENTS.LOBBY_COUNTDOWN, () => {
        setPhase("countdown");
      }),
      subscribe<QuestionStartPayload>(SOCKET_EVENTS.QUESTION_START, (q) => {
        setPhase("question_active");
        setActiveQuestion(q);
        setSelectedIndex(null);
        setAnswerLocked(false);
        setReveal(null);
      }),
      subscribe<AnswerAckPayload>(SOCKET_EVENTS.ANSWER_ACK, (ack) => {
        if (ack.accepted) {
          setAnswerLocked(true);
        } else if (ack.reason) {
          setError(`Answer rejected: ${ack.reason}`);
        }
      }),
      subscribe<QuestionRevealPayload>(SOCKET_EVENTS.QUESTION_REVEAL, (rev) => {
        setPhase("reveal");
        setReveal(rev);
      }),
      subscribe<LeaderboardUpdatePayload>(
        SOCKET_EVENTS.LEADERBOARD_UPDATE,
        (lb) => {
          setPhase("leaderboard");
          setLeaderboard(lb);
        },
      ),
      subscribe(SOCKET_EVENTS.LOBBY_KICKED, () => {
        setKicked(true);
      }),
      subscribe(SOCKET_EVENTS.GAME_END, () => {
        router.push(`/results/${roomCode}`);
      }),
      subscribe<{ message: string }>(SOCKET_EVENTS.ERROR, (err) => {
        setError(err.message);
      }),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [nickname, roomCode, connectSocket, subscribe, router]);

  const submitAnswer = useCallback(
    (chosenIndex: number) => {
      if (!activeQuestion || answerLocked || phase !== "question_active") {
        return;
      }
      setSelectedIndex(chosenIndex);
      emitEvent(SOCKET_EVENTS.ANSWER_SUBMIT, {
        roomCode,
        questionId: activeQuestion.question.id,
        chosenIndex,
      });
    },
    [activeQuestion, answerLocked, phase, emitEvent, roomCode],
  );

  // Keyboard shortcuts 1-4 for accessibility
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= "1" && e.key <= "4") {
        submitAnswer(Number(e.key) - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitAnswer]);

  if (!nickname) {
    function handleNickSubmit(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const trimmed = nickInput.trim();
      if (!trimmed) return;
      sessionStorage.setItem(`notearena:nick:${roomCode}`, trimmed);
      setNickname(trimmed);
    }

    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <form
          onSubmit={handleNickSubmit}
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
        >
          <h1 className="text-xl font-bold text-white">
            Join Room {roomCode}
          </h1>
          <input
            type="text"
            required
            maxLength={32}
            value={nickInput}
            onChange={(e) => setNickInput(e.target.value)}
            placeholder="Enter your nickname"
            className="mt-4 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-white"
          />
          <button
            type="submit"
            className="mt-4 w-full rounded-xl bg-indigo-600 py-3 font-bold text-white"
          >
            Enter Lobby
          </button>
        </form>
      </main>
    );
  }

  if (kicked) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-5 text-center">
        <h1 className="text-2xl font-bold text-rose-400">Removed from Room</h1>
        <p className="mt-2 text-sm text-slate-400">
          The host removed you from room {roomCode}.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col px-4 py-6">
      {status === "reconnecting" && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm font-semibold text-amber-300"
        >
          Reconnecting...
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm text-rose-300"
        >
          {error}
        </div>
      )}

      {phase === "lobby" && (
        <div className="my-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <p className="text-xs font-semibold text-indigo-400 uppercase">
            Room {roomCode}
          </p>
          <h1 className="mt-2 text-2xl font-extrabold text-white">
            You&apos;re in, {nickname}!
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Waiting for the host to start the game...
          </p>
        </div>
      )}

      {phase === "countdown" && (
        <div className="my-auto text-center">
          <p className="text-xl font-extrabold text-indigo-300">
            Starting soon...
          </p>
        </div>
      )}

      {phase === "question_active" && activeQuestion && (
        <div className="animate-pop flex flex-1 flex-col justify-between gap-6">
          <div className="flex flex-col items-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
            <CountdownRing
              serverStartTs={activeQuestion.serverStartTs}
              durationMs={activeQuestion.durationMs}
              clockOffsetMs={clockOffsetMs}
            />
            <h2 className="mt-4 text-lg font-bold text-white sm:text-xl">
              {activeQuestion.question.text}
            </h2>
          </div>

          {answerLocked ? (
            <div className="rounded-2xl border border-indigo-500/40 bg-indigo-500/15 p-8 text-center">
              <p className="text-xl font-extrabold text-indigo-200">
                Answer Locked!
              </p>
              <p className="mt-1 text-sm text-slate-300">
                Waiting for other players...
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {activeQuestion.question.options.map((opt, idx) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => submitAnswer(idx)}
                  className={`min-h-[76px] rounded-2xl border px-4 py-4 text-left text-base font-bold text-white shadow-lg transition focus:outline-none focus:ring-2 focus:ring-white ${CHOICE_STYLES[idx]} ${
                    selectedIndex === idx ? "ring-2 ring-white" : ""
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {phase === "reveal" && reveal && (
        <div className="animate-pop my-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
          <p
            className={`text-2xl font-black ${
              selectedIndex === reveal.correctIndex
                ? "text-emerald-400"
                : "text-rose-400"
            }`}
          >
            {selectedIndex === reveal.correctIndex ? "Correct!" : "Time's Up / Incorrect"}
          </p>
          <p className="mt-3 text-sm text-slate-200">{reveal.explanation}</p>
          <p className="mt-2 text-xs font-semibold text-indigo-300">
            Source: {reveal.sourceFilename}, p.{reveal.sourcePage}
          </p>
        </div>
      )}

      {phase === "leaderboard" && leaderboard && (
        <div className="animate-pop my-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="text-center text-xl font-extrabold text-white">
            Standings
          </h2>
          {leaderboard.self && (
            <div className="mt-4 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-4 py-3 text-center text-sm font-bold text-indigo-200">
              Your Rank: #{leaderboard.self.rank} · {leaderboard.self.score} pts
            </div>
          )}
          <ol className="mt-4 space-y-2">
            {leaderboard.top10.map((entry: LeaderboardEntry) => (
              <li
                key={entry.playerId}
                className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm"
              >
                <span className="font-semibold text-white">
                  #{entry.rank} {entry.nickname}
                </span>
                <span className="font-bold text-indigo-300 tabular-nums">
                  {entry.score}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </main>
  );
}
