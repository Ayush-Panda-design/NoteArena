import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { performance } from "node:perf_hooks";
import {
  type AnswerAckPayload,
  type QuestionStartPayload,
  SOCKET_EVENTS,
} from "@notearena/shared";
import { Server as SocketIOServer } from "socket.io";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { GameEngine, type GamePersistence } from "../src/game/engine.js";
import { InMemoryRoomStore, type ServerQuestion } from "../src/game/store.js";
import { authenticateSocketHandshake, signAuthToken } from "../src/lib/auth.js";

const HOST_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "host@notearena.local",
  name: "LoadTest Host",
  avatar: null,
};

const QUESTIONS: ServerQuestion[] = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    quizSetId: "33333333-3333-4333-8333-333333333333",
    text: "Which organelle produces cellular ATP?",
    options: ["Golgi", "Mitochondrion", "Lysosome", "Ribosome"],
    correctIndex: 1,
    explanation: "Mitochondria produce ATP.",
    sourceDocumentId: "22222222-2222-4222-8222-222222222222",
    sourceFilename: "Biology_101.pdf",
    sourcePage: 1,
    sourceQuote: "Mitochondria produce ATP.",
    difficulty: "easy",
  },
];

function onceEvent<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event, (data: T) => resolve(data));
  });
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))] ?? 0;
}

async function main(): Promise<void> {
  const playerCount = 50;
  const mockPersistence: GamePersistence = {
    async loadQuizForGame() {
      return QUESTIONS;
    },
    async createGameRecord() {
      return;
    },
    async roomCodeExists() {
      return false;
    },
    async persistFinishedGame() {
      return;
    },
  };

  const httpServer = createServer();
  const io = new SocketIOServer(httpServer, { cors: { origin: "*" } });
  io.use((socket, next) => {
    try {
      socket.data.auth = authenticateSocketHandshake(
        socket.handshake.headers.cookie,
        socket.handshake.auth as Record<string, unknown> | undefined,
      );
      next();
    } catch (err) {
      next(err instanceof Error ? err : new Error("Unauthorized"));
    }
  });

  const engine = new GameEngine(io, new InMemoryRoomStore(), mockPersistence, {
    revealMs: 50,
    leaderboardMs: 50,
  });
  io.on("connection", (socket) => engine.registerSocket(socket));

  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const port = (httpServer.address() as AddressInfo).port;
  const url = `http://localhost:${port}`;

  const { roomCode } = await engine.createRoom({
    quizSetId: QUESTIONS[0]!.quizSetId,
    hostUserId: HOST_USER.id,
    settings: { questionTimeSec: 10, countdownSec: 3, maxPlayers: 60 },
  });

  const host = ioClient(url, { auth: { token: signAuthToken(HOST_USER) } });
  await onceEvent(host, "connect");
  const hostState = onceEvent(host, SOCKET_EVENTS.ROOM_STATE);
  host.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode });
  await hostState;

  const players: ClientSocket[] = [];
  for (let i = 1; i <= playerCount; i++) {
    const client = ioClient(url, { auth: { nickname: `Player_${i}` } });
    players.push(client);
  }

  await Promise.all(players.map((p) => onceEvent(p, "connect")));
  await Promise.all(
    players.map((p, idx) => {
      const joined = onceEvent(p, SOCKET_EVENTS.ROOM_STATE);
      p.emit(SOCKET_EVENTS.ROOM_JOIN, {
        roomCode,
        nickname: `Player_${idx + 1}`,
      });
      return joined;
    }),
  );

  const qStartPromises = players.map((p) =>
    onceEvent<QuestionStartPayload>(p, SOCKET_EVENTS.QUESTION_START),
  );
  host.emit(SOCKET_EVENTS.GAME_START, { roomCode });
  const qStarts = await Promise.all(qStartPromises);
  const questionId = qStarts[0]!.question.id;

  const gameEndPromise = onceEvent(host, SOCKET_EVENTS.GAME_END);

  const latenciesMs = await Promise.all(
    players.map(
      (p, idx) =>
        new Promise<number>((resolve, reject) => {
          const t0 = performance.now();
          p.once(SOCKET_EVENTS.ANSWER_ACK, (ack: AnswerAckPayload) => {
            const elapsed = performance.now() - t0;
            if (!ack.accepted) {
              reject(new Error(`Player ${idx + 1} rejected: ${ack.reason}`));
              return;
            }
            resolve(elapsed);
          });
          p.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
            roomCode,
            questionId,
            chosenIndex: idx % 4,
          });
        }),
    ),
  );

  await gameEndPromise;

  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const minMs = sorted[0] ?? 0;
  const p50Ms = percentile(sorted, 50);
  const p95Ms = percentile(sorted, 95);
  const maxMs = sorted[sorted.length - 1] ?? 0;

  console.log(
    JSON.stringify({
      players: playerCount,
      acked: sorted.length,
      minMs: Number(minMs.toFixed(2)),
      p50Ms: Number(p50Ms.toFixed(2)),
      p95Ms: Number(p95Ms.toFixed(2)),
      maxMs: Number(maxMs.toFixed(2)),
    }),
  );

  for (const p of players) p.disconnect();
  host.disconnect();
  await new Promise<void>((resolve) => io.close(() => httpServer.close(() => resolve())));
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
