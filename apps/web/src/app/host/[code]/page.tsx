"use client";

import {
  type GamePhase,
  type LeaderboardEntry,
  type LobbyPlayer,
  type QuestionRevealPayload,
  type QuestionStartPayload,
  SOCKET_EVENTS,
} from "@notearena/shared";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { CountdownRing } from "@/components/CountdownRing";
import { useNoteArenaSocket } from "@/context/SocketContext";

interface RoomStateSnapshot {
  roomCode: string;
  phase: GamePhase;
  players: LobbyPlayer[];
  totalQuestions: number;
  question: QuestionStartPayload["question"] | null;
  serverStartTs: number | null;
  durationMs: number;
}

const OPTION_LABELS = ["A", "B", "C", "D"] as const;
const BAR_COLORS = [
  "bg-rose-500",
  "bg-blue-500",
  "bg-amber-500",
  "bg-emerald-500",
] as const;

export default function HostRoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const roomCode = params.code.toUpperCase();

  const { status, clockOffsetMs, connectSocket, emitEvent, subscribe } =
    useNoteArenaSocket();

  const [phase, setPhase] = useState<GamePhase>("lobby");
  const [players, setPlayers] = useState<LobbyPlayer[]>([]);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [activeQuestion, setActiveQuestion] =
    useState<QuestionStartPayload | null>(null);
  const [liveDist, setLiveDist] = useState<[number, number, number, number]>([
    0, 0, 0, 0,
  ]);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [reveal, setReveal] = useState<QuestionRevealPayload | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState("");

  useEffect(() => {
    setJoinUrl(`${window.location.origin}/join?code=${roomCode}`);
    const socket = connectSocket();
    const joinRoom = () => {
      socket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode });
    };
    if (socket.connected) {
      joinRoom();
    } else {
      socket.once("connect", joinRoom);
    }

    const unsubs = [
      subscribe<RoomStateSnapshot>(SOCKET_EVENTS.ROOM_STATE, (snap) => {
        setPhase(snap.phase);
        setPlayers(snap.players);
      }),
      subscribe<{ player: LobbyPlayer }>(
        SOCKET_EVENTS.LOBBY_PLAYER_JOINED,
        ({ player }) => {
          setPlayers((prev) =>
            prev.some((p) => p.playerId === player.playerId)
              ? prev
              : [...prev, player],
          );
        },
      ),
      subscribe<{ playerId: string }>(
        SOCKET_EVENTS.LOBBY_PLAYER_LEFT,
        ({ playerId }) => {
          setPlayers((prev) => prev.filter((p) => p.playerId !== playerId));
        },
      ),
      subscribe<{ countdownSec: number }>(
        SOCKET_EVENTS.LOBBY_COUNTDOWN,
        (data) => {
          setPhase("countdown");
          setCountdownSec(data.countdownSec);
        },
      ),
      subscribe<QuestionStartPayload>(SOCKET_EVENTS.QUESTION_START, (q) => {
        setPhase("question_active");
        setActiveQuestion(q);
        setReveal(null);
        setLiveDist([0, 0, 0, 0]);
        setAnsweredCount(0);
      }),
      subscribe<{
        distribution: [number, number, number, number];
        answeredCount: number;
      }>(SOCKET_EVENTS.QUESTION_DISTRIBUTION, (data) => {
        setLiveDist(data.distribution);
        setAnsweredCount(data.answeredCount);
      }),
      subscribe<QuestionRevealPayload>(SOCKET_EVENTS.QUESTION_REVEAL, (rev) => {
        setPhase("reveal");
        setReveal(rev);
        setLiveDist(rev.distribution);
      }),
      subscribe<{ top10: LeaderboardEntry[] }>(
        SOCKET_EVENTS.LEADERBOARD_UPDATE,
        ({ top10 }) => {
          setPhase("leaderboard");
          setLeaderboard(top10);
        },
      ),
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
  }, [roomCode, connectSocket, subscribe, router]);

  function handleKick(playerId: string) {
    emitEvent(SOCKET_EVENTS.LOBBY_KICK, { roomCode, playerId });
  }

  function handleStart() {
    emitEvent(SOCKET_EVENTS.GAME_START, { roomCode });
  }

  const maxDist = Math.max(1, ...liveDist);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {status === "reconnecting" && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm font-semibold text-amber-300"
        >
          Reconnecting to game server...
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {error}
        </div>
      )}

      {phase === "lobby" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
            <span className="text-xs font-semibold tracking-wider text-indigo-400 uppercase">
              Room Code
            </span>
            <p className="mt-2 text-5xl font-black tracking-[0.2em] text-white sm:text-6xl">
              {roomCode}
            </p>
            {joinUrl && (
              <div className="mt-6 rounded-2xl bg-white p-4">
                <QRCodeSVG value={joinUrl} size={176} />
              </div>
            )}
            <p className="mt-4 text-xs text-slate-400">
              Scan or visit <span className="text-slate-200">/join</span> with
              code <span className="font-bold text-white">{roomCode}</span>
            </p>
          </section>

          <section className="flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div>
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold text-white">
                  Players ({players.length})
                </h1>
              </div>
              {players.length === 0 ? (
                <p className="mt-6 text-sm text-slate-400">
                  Waiting for players to join...
                </p>
              ) : (
                <ul className="mt-4 space-y-2">
                  {players.map((player) => (
                    <li
                      key={player.playerId}
                      className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5"
                    >
                      <span className="font-semibold text-white">
                        {player.nickname}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleKick(player.playerId)}
                        className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/10"
                      >
                        Kick
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <button
              type="button"
              disabled={players.length === 0}
              onClick={handleStart}
              className="mt-6 w-full rounded-xl bg-indigo-600 px-6 py-4 text-base font-extrabold text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500 disabled:opacity-50"
            >
              Start Game
            </button>
          </section>
        </div>
      )}

      {phase === "countdown" && (
        <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
          <p className="text-sm font-semibold text-indigo-400 uppercase">
            Get Ready
          </p>
          <p className="mt-3 text-7xl font-black text-white">
            {countdownSec ?? 5}
          </p>
        </div>
      )}

      {(phase === "question_active" || phase === "reveal") && activeQuestion && (
        <div className="animate-pop space-y-6">
          <div className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div>
              <p className="text-xs font-semibold text-indigo-400 uppercase">
                Question {activeQuestion.questionIndex + 1} of{" "}
                {activeQuestion.totalQuestions}
              </p>
              <h2 className="mt-2 text-2xl font-bold text-white">
                {activeQuestion.question.text}
              </h2>
            </div>
            {phase === "question_active" && (
              <CountdownRing
                serverStartTs={activeQuestion.serverStartTs}
                durationMs={activeQuestion.durationMs}
                clockOffsetMs={clockOffsetMs}
              />
            )}
          </div>

          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-300 uppercase">
                Live Answer Distribution
              </h3>
              <span className="text-xs text-slate-400">
                {answeredCount} / {players.length} answered
              </span>
            </div>

            <div className="space-y-3">
              {activeQuestion.question.options.map((opt, idx) => {
                const count = liveDist[idx] ?? 0;
                const pct = Math.round((count / maxDist) * 100);
                const isCorrect = reveal?.correctIndex === idx;
                return (
                  <div key={opt} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span
                        className={`font-medium ${
                          isCorrect ? "text-emerald-300" : "text-slate-200"
                        }`}
                      >
                        {OPTION_LABELS[idx]}. {opt}
                        {isCorrect ? " ✓" : ""}
                      </span>
                      <span className="font-bold text-white tabular-nums">
                        {count}
                      </span>
                    </div>
                    <div className="h-3 overflow-hidden rounded-full bg-[var(--bg)]">
                      <div
                        className={`h-full transition-all duration-300 ${BAR_COLORS[idx]}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {reveal && (
              <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
                <p className="font-semibold text-emerald-200">
                  {reveal.explanation}
                </p>
                <p className="mt-1 text-xs text-emerald-300/80">
                  Source: {reveal.sourceFilename}, p.{reveal.sourcePage}
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {phase === "leaderboard" && (
        <section className="animate-pop rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="text-center text-2xl font-extrabold text-white">
            Leaderboard
          </h2>
          <ol className="mt-6 space-y-2.5">
            {leaderboard.map((entry) => (
              <li
                key={entry.playerId}
                className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3"
              >
                <span className="font-bold text-white">
                  #{entry.rank} {entry.nickname}
                </span>
                <span className="font-extrabold text-indigo-300 tabular-nums">
                  {entry.score} pts
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
