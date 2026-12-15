import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  type AnswerAckPayload,
  type GameSettings,
  type LeaderboardEntry,
  type QuestionRevealPayload,
  type QuestionStartPayload,
  SOCKET_EVENTS,
} from "@notearena/shared";
import { Server as SocketIOServer } from "socket.io";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { GameEngine, type GamePersistence } from "../src/game/engine.js";
import {
  calculateQuestionScore,
  generateRoomCode,
} from "../src/game/scoring.js";
import {
  InMemoryRoomStore,
  type RoomState,
  type ServerQuestion,
} from "../src/game/store.js";
import { authenticateSocketHandshake, signAuthToken } from "../src/lib/auth.js";

const HOST_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "host@notearena.local",
  name: "Demo Host",
  avatar: null,
};

const SAMPLE_QUESTIONS: ServerQuestion[] = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    quizSetId: "33333333-3333-4333-8333-333333333333",
    text: "Which organelle generates most cellular ATP?",
    options: ["Golgi", "Mitochondrion", "Lysosome", "Peroxisome"],
    correctIndex: 1,
    explanation: "Mitochondria produce ATP via oxidative phosphorylation.",
    sourceDocumentId: "22222222-2222-4222-8222-222222222222",
    sourceFilename: "Biology_101.pdf",
    sourcePage: 1,
    sourceQuote: "Mitochondria generate most cellular ATP.",
    difficulty: "easy",
  },
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
    quizSetId: "33333333-3333-4333-8333-333333333333",
    text: "What molecule do ribosomes translate?",
    options: ["tDNA", "mRNA", "ATP", "Lipids"],
    correctIndex: 1,
    explanation: "Ribosomes translate mRNA into polypeptide chains.",
    sourceDocumentId: "22222222-2222-4222-8222-222222222222",
    sourceFilename: "Biology_101.pdf",
    sourcePage: 2,
    sourceQuote: "Ribosomes translate mRNA into polypeptides.",
    difficulty: "medium",
  },
];

function onceEvent<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event, (data: T) => resolve(data));
  });
}

describe("scoring and room code", () => {
  it("generates unambiguous 6-char room codes", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    }
  });

  it("scales points linearly with remaining time and applies capped streak bonus", () => {
    expect(
      calculateQuestionScore({
        isCorrect: true,
        responseMs: 0,
        durationMs: 10000,
        priorStreak: 0,
      }),
    ).toBe(1000);

    expect(
      calculateQuestionScore({
        isCorrect: true,
        responseMs: 10000,
        durationMs: 10000,
        priorStreak: 0,
      }),
    ).toBe(500);

    // Streak capped at +50%
    expect(
      calculateQuestionScore({
        isCorrect: true,
        responseMs: 0,
        durationMs: 10000,
        priorStreak: 10,
      }),
    ).toBe(1500);

    // Wrong or late = 0
    expect(
      calculateQuestionScore({
        isCorrect: false,
        responseMs: 500,
        durationMs: 10000,
        priorStreak: 3,
      }),
    ).toBe(0);
    expect(
      calculateQuestionScore({
        isCorrect: true,
        responseMs: 10001,
        durationMs: 10000,
        priorStreak: 2,
      }),
    ).toBe(0);
  });
});

describe("GameEngine 3-player Socket.io integration", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it("runs a complete 3-player game with duplicate/late rejection, reconnect, and no early answer leaks", async () => {
    let persistedState: RoomState | null = null;
    let persistedLeaderboard: LeaderboardEntry[] = [];

    const mockPersistence: GamePersistence = {
      async loadQuizForGame() {
        return SAMPLE_QUESTIONS;
      },
      async createGameRecord() {
        return;
      },
      async roomCodeExists() {
        return false;
      },
      async persistFinishedGame(state, leaderboard) {
        persistedState = state;
        persistedLeaderboard = leaderboard;
      },
    };

    const httpServer: HttpServer = createServer();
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

    const store = new InMemoryRoomStore();
    const engine = new GameEngine(io, store, mockPersistence, {
      revealMs: 120,
      leaderboardMs: 150,
      hostPauseMs: 500,
    });
    io.on("connection", (socket) => engine.registerSocket(socket));

    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const url = `http://localhost:${port}`;

    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          io.close(() => httpServer.close(() => resolve()));
        }),
    );

    const { roomCode } = await engine.createRoom({
      quizSetId: SAMPLE_QUESTIONS[0]!.quizSetId,
      hostUserId: HOST_USER.id,
      settings: {
        questionTimeSec: 5,
        countdownSec: 3,
        maxPlayers: 10,
      } satisfies GameSettings,
    });

    const hostToken = signAuthToken(HOST_USER);
    const host = ioClient(url, { auth: { token: hostToken } });
    const alice = ioClient(url, { auth: { nickname: "Alice" } });
    const bob = ioClient(url, { auth: { nickname: "Bob" } });
    const charlie = ioClient(url, { auth: { nickname: "Charlie" } });

    cleanups.push(async () => {
      host.disconnect();
      alice.disconnect();
      bob.disconnect();
      charlie.disconnect();
    });

    await Promise.all([
      onceEvent(host, "connect"),
      onceEvent(alice, "connect"),
      onceEvent(bob, "connect"),
      onceEvent(charlie, "connect"),
    ]);

    // Join room
    const hostJoined = onceEvent(host, SOCKET_EVENTS.ROOM_STATE);
    host.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode });
    await hostJoined;

    const aliceJoined = onceEvent(alice, SOCKET_EVENTS.ROOM_STATE);
    alice.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode, nickname: "Alice" });
    await aliceJoined;

    const bobJoined = onceEvent(bob, SOCKET_EVENTS.ROOM_STATE);
    bob.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode, nickname: "Bob" });
    await bobJoined;

    const charlieJoined = onceEvent(charlie, SOCKET_EVENTS.ROOM_STATE);
    charlie.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode, nickname: "Charlie" });
    await charlieJoined;

    // Start game -> wait for Q1
    const q1StartPromise = onceEvent<QuestionStartPayload>(
      alice,
      SOCKET_EVENTS.QUESTION_START,
    );
    host.emit(SOCKET_EVENTS.GAME_START, { roomCode });
    const q1Start = await q1StartPromise;

    // Verify correct answer & explanation are NEVER leaked before reveal
    expect("correctIndex" in q1Start.question).toBe(false);
    expect("explanation" in q1Start.question).toBe(false);
    expect(q1Start.question.id).toBe(SAMPLE_QUESTIONS[0]!.id);

    // Alice answers fast & right; duplicate answer is rejected
    const aliceAck1 = onceEvent<AnswerAckPayload>(
      alice,
      SOCKET_EVENTS.ANSWER_ACK,
    );
    alice.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q1Start.question.id,
      chosenIndex: 1,
    });
    expect((await aliceAck1).accepted).toBe(true);

    const aliceDupAck = onceEvent<AnswerAckPayload>(
      alice,
      SOCKET_EVENTS.ANSWER_ACK,
    );
    alice.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q1Start.question.id,
      chosenIndex: 0,
    });
    const dupResult = await aliceDupAck;
    expect(dupResult.accepted).toBe(false);
    expect(dupResult.reason).toBe("already_answered");

    // Bob answers slightly slower & right; Charlie answers wrong -> auto-advances to reveal
    await new Promise((r) => setTimeout(r, 80));
    const revealPromise = onceEvent<QuestionRevealPayload>(
      alice,
      SOCKET_EVENTS.QUESTION_REVEAL,
    );
    const lbPromise = onceEvent<{
      top10: LeaderboardEntry[];
      self: LeaderboardEntry | null;
    }>(alice, SOCKET_EVENTS.LEADERBOARD_UPDATE);

    bob.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q1Start.question.id,
      chosenIndex: 1,
    });
    charlie.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q1Start.question.id,
      chosenIndex: 2,
    });

    const reveal1 = await revealPromise;
    expect(reveal1.correctIndex).toBe(1);
    expect(reveal1.sourceFilename).toBe("Biology_101.pdf");
    expect(reveal1.sourcePage).toBe(1);
    expect(reveal1.distribution).toEqual([0, 2, 1, 0]);

    const lb1 = await lbPromise;
    expect(lb1.top10[0]?.nickname).toBe("Alice");
    expect(lb1.top10[1]?.nickname).toBe("Bob");
    expect(lb1.top10[2]?.nickname).toBe("Charlie");
    expect(lb1.top10[2]?.score).toBe(0);

    // Mid-game disconnect & reconnect for Bob before/during Q2
    bob.disconnect();
    const q2StartPromise = onceEvent<QuestionStartPayload>(
      alice,
      SOCKET_EVENTS.QUESTION_START,
    );
    const q2Start = await q2StartPromise;

    const bobReconnect = ioClient(url, { auth: { nickname: "Bob" } });
    cleanups.push(async () => {
      bobReconnect.disconnect();
    });
    await onceEvent(bobReconnect, "connect");
    const bobStatePromise = onceEvent<{
      phase: string;
      players: Array<{ nickname: string; score: number }>;
      question: { id: string } | null;
    }>(bobReconnect, SOCKET_EVENTS.ROOM_STATE);
    bobReconnect.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode, nickname: "Bob" });
    const bobRestored = await bobStatePromise;
    expect(bobRestored.phase).toBe("question_active");
    expect(bobRestored.question?.id).toBe(q2Start.question.id);
    const restoredBob = bobRestored.players.find((p) => p.nickname === "Bob");
    expect(restoredBob?.score).toBeGreaterThan(0);

    // Finish Q2 and verify late answer rejection after reveal
    const q2RevealPromise = onceEvent<QuestionRevealPayload>(
      alice,
      SOCKET_EVENTS.QUESTION_REVEAL,
    );
    const gameEndPromise = onceEvent<{
      leaderboard: LeaderboardEntry[];
      reviewQuestions: ServerQuestion[];
    }>(alice, SOCKET_EVENTS.GAME_END);

    alice.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q2Start.question.id,
      chosenIndex: 1,
    });
    bobReconnect.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q2Start.question.id,
      chosenIndex: 1,
    });
    const charlieQ2Ack = onceEvent<AnswerAckPayload>(
      charlie,
      SOCKET_EVENTS.ANSWER_ACK,
    );
    charlie.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q2Start.question.id,
      chosenIndex: 1,
    });
    expect((await charlieQ2Ack).accepted).toBe(true);
    await q2RevealPromise;

    // Late answer after reveal started
    const lateAckPromise = onceEvent<AnswerAckPayload>(
      charlie,
      SOCKET_EVENTS.ANSWER_ACK,
    );
    charlie.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      roomCode,
      questionId: q2Start.question.id,
      chosenIndex: 1,
    });
    const lateAck = await lateAckPromise;
    expect(lateAck.accepted).toBe(false);

    const gameEnd = await gameEndPromise;
    expect(gameEnd.leaderboard[0]?.nickname).toBe("Alice");
    expect(gameEnd.reviewQuestions).toHaveLength(2);
    expect(persistedState).not.toBeNull();
    expect(persistedLeaderboard).toHaveLength(3);
  }, 15000);
});
