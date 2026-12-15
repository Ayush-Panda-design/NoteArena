import { randomUUID } from "node:crypto";
import {
  type GameSettings,
  GameSettingsSchema,
  GuestNicknameSchema,
  KickPlayerInputSchema,
  type LeaderboardEntry,
  type QuestionPublic,
  type QuestionRevealPayload,
  RoomCodeSchema,
  SOCKET_EVENTS,
  SocketSubmitAnswerSchema,
  StartGameInputSchema,
} from "@notearena/shared";
import { eq } from "drizzle-orm";
import type { Server as SocketIOServer, Socket } from "socket.io";
import { db } from "../db/index.js";
import {
  documents,
  gameAnswers,
  gamePlayers,
  games,
  questions,
  quizSets,
} from "../db/schema.js";
import type { SocketAuthResult } from "../lib/auth.js";
import { checkRateLimit, getRedis } from "../lib/redis.js";
import { calculateQuestionScore, generateRoomCode } from "./scoring.js";
import type {
  PlayerAnswerRecord,
  RoomPlayerState,
  RoomState,
  RoomStateStore,
  ServerQuestion,
} from "./store.js";

export interface GamePersistence {
  loadQuizForGame(
    quizSetId: string,
    hostUserId: string,
  ): Promise<ServerQuestion[] | null>;
  createGameRecord(params: {
    gameId: string;
    quizSetId: string;
    hostId: string;
    roomCode: string;
    settings: GameSettings;
  }): Promise<void>;
  roomCodeExists(roomCode: string): Promise<boolean>;
  persistFinishedGame(state: RoomState, leaderboard: LeaderboardEntry[]): Promise<void>;
}

export class DrizzleGamePersistence implements GamePersistence {
  async loadQuizForGame(
    quizSetId: string,
    hostUserId: string,
  ): Promise<ServerQuestion[] | null> {
    const [quiz] = await db
      .select()
      .from(quizSets)
      .where(eq(quizSets.id, quizSetId));

    if (!quiz || quiz.ownerId !== hostUserId) {
      return null;
    }

    const rows = await db
      .select({
        id: questions.id,
        quizSetId: questions.quizSetId,
        text: questions.text,
        options: questions.options,
        correctIndex: questions.correctIndex,
        explanation: questions.explanation,
        sourceDocumentId: questions.sourceDocumentId,
        sourceFilename: documents.filename,
        sourcePage: questions.sourcePage,
        sourceQuote: questions.sourceQuote,
        difficulty: questions.difficulty,
      })
      .from(questions)
      .innerJoin(documents, eq(questions.sourceDocumentId, documents.id))
      .where(eq(questions.quizSetId, quizSetId));

    return rows;
  }

  async createGameRecord(params: {
    gameId: string;
    quizSetId: string;
    hostId: string;
    roomCode: string;
    settings: GameSettings;
  }): Promise<void> {
    await db.insert(games).values({
      id: params.gameId,
      quizSetId: params.quizSetId,
      hostId: params.hostId,
      roomCode: params.roomCode,
      status: "lobby",
      settings: params.settings,
    });
  }

  async roomCodeExists(roomCode: string): Promise<boolean> {
    const existing = await db
      .select({ id: games.id })
      .from(games)
      .where(eq(games.roomCode, roomCode));
    return existing.length > 0;
  }

  async persistFinishedGame(
    state: RoomState,
    leaderboard: LeaderboardEntry[],
  ): Promise<void> {
    const rankByPlayer = new Map(
      leaderboard.map((entry) => [entry.playerId, entry.rank]),
    );

    await db
      .update(games)
      .set({
        status: "finished",
        endedAt: new Date(),
      })
      .where(eq(games.id, state.gameId));

    if (state.players.length > 0) {
      await db.insert(gamePlayers).values(
        state.players.map((p) => ({
          id: p.playerId,
          gameId: state.gameId,
          userId: p.userId,
          nickname: p.nickname,
          finalScore: p.score,
          finalRank: rankByPlayer.get(p.playerId) ?? null,
        })),
      );
    }

    const answerRows: Array<{
      gameId: string;
      playerId: string;
      questionId: string;
      chosenIndex: number;
      isCorrect: boolean;
      responseMs: number;
      pointsAwarded: number;
    }> = [];

    for (const perQuestion of Object.values(state.answers)) {
      for (const ans of Object.values(perQuestion)) {
        answerRows.push({
          gameId: state.gameId,
          playerId: ans.playerId,
          questionId: ans.questionId,
          chosenIndex: ans.chosenIndex,
          isCorrect: ans.isCorrect,
          responseMs: ans.responseMs,
          pointsAwarded: ans.pointsAwarded,
        });
      }
    }

    if (answerRows.length > 0) {
      await db.insert(gameAnswers).values(answerRows);
    }
  }
}

export interface GameEngineOptions {
  revealMs?: number;
  leaderboardMs?: number;
  hostPauseMs?: number;
  roomTtlSec?: number;
}

function toPublicQuestion(q: ServerQuestion): QuestionPublic {
  return {
    id: q.id,
    quizSetId: q.quizSetId,
    text: q.text,
    options: q.options,
    difficulty: q.difficulty,
  };
}

function computeLeaderboard(players: RoomPlayerState[]): LeaderboardEntry[] {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((p, idx) => ({
    playerId: p.playerId,
    nickname: p.nickname,
    score: p.score,
    rank: idx + 1,
    streak: p.streak,
  }));
}

export class GameEngine {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly hostDisconnectTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  private readonly socketRoomMap = new Map<string, string>();
  private readonly revealMs: number;
  private readonly leaderboardMs: number;
  private readonly hostPauseMs: number;
  private readonly roomTtlSec: number;

  constructor(
    private readonly io: SocketIOServer,
    private readonly store: RoomStateStore,
    private readonly persistence: GamePersistence = new DrizzleGamePersistence(),
    options: GameEngineOptions = {},
  ) {
    this.revealMs = options.revealMs ?? 3000;
    this.leaderboardMs = options.leaderboardMs ?? 3000;
    this.hostPauseMs = options.hostPauseMs ?? 30_000;
    this.roomTtlSec = options.roomTtlSec ?? 7200;
  }

  async createRoom(params: {
    quizSetId: string;
    hostUserId: string;
    settings?: Partial<GameSettings> | undefined;
  }): Promise<{ gameId: string; roomCode: string }> {
    const questionsList = await this.persistence.loadQuizForGame(
      params.quizSetId,
      params.hostUserId,
    );
    if (!questionsList || questionsList.length === 0) {
      throw new Error("Quiz set not found or has no questions");
    }

    let roomCode = generateRoomCode();
    for (let i = 0; i < 10; i++) {
      const takenInStore = await this.store.get(roomCode);
      const takenInDb = await this.persistence.roomCodeExists(roomCode);
      if (!takenInStore && !takenInDb) {
        break;
      }
      roomCode = generateRoomCode();
    }

    const gameId = randomUUID();
    const settings = GameSettingsSchema.parse(params.settings ?? {});

    await this.persistence.createGameRecord({
      gameId,
      quizSetId: params.quizSetId,
      hostId: params.hostUserId,
      roomCode,
      settings,
    });

    const initialState: RoomState = {
      gameId,
      roomCode,
      quizSetId: params.quizSetId,
      hostUserId: params.hostUserId,
      hostSocketId: null,
      phase: "lobby",
      settings,
      questions: questionsList,
      currentQuestionIndex: -1,
      questionStartTs: null,
      durationMs: settings.questionTimeSec * 1000,
      players: [],
      answers: {},
    };

    await this.store.set(roomCode, initialState, this.roomTtlSec);
    return { gameId, roomCode };
  }

  registerSocket(socket: Socket): void {
    const auth = socket.data.auth as SocketAuthResult;

    socket.on(SOCKET_EVENTS.CLOCK_PING, (payload: { clientTs?: number }) => {
      socket.emit(SOCKET_EVENTS.CLOCK_PONG, {
        clientTs: payload?.clientTs ?? 0,
        serverTs: Date.now(),
      });
    });

    socket.on(
      SOCKET_EVENTS.ROOM_JOIN,
      async (raw: { roomCode?: string; nickname?: string }) => {
        try {
          const ip = socket.handshake.address || socket.id;
          const rl = await checkRateLimit(
            getRedis(),
            `ratelimit:join:${ip}`,
            20,
            60,
          );
          if (!rl.allowed) {
            socket.emit(SOCKET_EVENTS.ERROR, {
              message: "Too many join attempts. Please wait a moment.",
            });
            return;
          }
        } catch {
          // Fail open if Redis is unavailable
        }
        await this.handleJoin(socket, auth, raw);
      },
    );

    socket.on(SOCKET_EVENTS.LOBBY_KICK, async (raw: unknown) => {
      await this.handleKick(socket, auth, raw);
    });

    socket.on(SOCKET_EVENTS.GAME_START, async (raw: unknown) => {
      await this.handleStart(socket, auth, raw);
    });

    socket.on(SOCKET_EVENTS.ANSWER_SUBMIT, async (raw: unknown) => {
      try {
        const rl = await checkRateLimit(
          getRedis(),
          `ratelimit:answer:${socket.id}`,
          10,
          10,
        );
        if (!rl.allowed) {
          socket.emit(SOCKET_EVENTS.ERROR, {
            message: "Answer rate limit exceeded.",
          });
          return;
        }
      } catch {
        // Fail open if Redis is unavailable
      }
      await this.handleAnswerSubmit(socket, raw);
    });

    socket.on("disconnect", async () => {
      await this.handleDisconnect(socket);
    });
  }

  private clearRoomTimer(roomCode: string): void {
    const existing = this.timers.get(roomCode);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(roomCode);
    }
  }

  private clearHostDisconnectTimer(roomCode: string): void {
    const existing = this.hostDisconnectTimers.get(roomCode);
    if (existing) {
      clearTimeout(existing);
      this.hostDisconnectTimers.delete(roomCode);
    }
  }

  private async handleJoin(
    socket: Socket,
    auth: SocketAuthResult,
    raw: { roomCode?: string; nickname?: string },
  ): Promise<void> {
    const codeParsed = RoomCodeSchema.safeParse(raw?.roomCode);
    if (!codeParsed.success) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Invalid room code" });
      return;
    }
    const roomCode = codeParsed.data;
    const state = await this.store.get(roomCode);
    if (!state) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Room not found" });
      return;
    }

    // Host joining/reconnecting
    if (!auth.isGuest && auth.user.id === state.hostUserId) {
      state.hostSocketId = socket.id;
      this.socketRoomMap.set(socket.id, roomCode);
      await socket.join(roomCode);

      if (state.phase === "paused" && state.previousPhase) {
        this.clearHostDisconnectTimer(roomCode);
        state.phase = state.previousPhase;
        state.previousPhase = undefined;
        await this.store.set(roomCode, state, this.roomTtlSec);
        this.io.to(roomCode).emit(SOCKET_EVENTS.GAME_RESUMED, {
          phase: state.phase,
        });
      } else {
        await this.store.set(roomCode, state, this.roomTtlSec);
      }

      socket.emit(SOCKET_EVENTS.ROOM_STATE, this.buildRoomStateSnapshot(state));
      return;
    }

    // Player joining/reconnecting
    const nickParsed = GuestNicknameSchema.safeParse(
      raw?.nickname ?? auth.nickname,
    );
    if (!nickParsed.success) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Nickname is required" });
      return;
    }
    const nickname = nickParsed.data;
    const lowerNick = nickname.toLowerCase();

    const existingPlayer = state.players.find(
      (p) =>
        p.nickname.toLowerCase() === lowerNick ||
        (!auth.isGuest && p.userId === auth.user.id),
    );

    if (existingPlayer) {
      if (existingPlayer.connected) {
        socket.emit(SOCKET_EVENTS.ERROR, {
          message: `Nickname "${nickname}" is already taken in this room`,
        });
        return;
      }
      // Mid-game reconnect
      existingPlayer.socketId = socket.id;
      existingPlayer.connected = true;
      this.socketRoomMap.set(socket.id, roomCode);
      await socket.join(roomCode);
      await this.store.set(roomCode, state, this.roomTtlSec);

      socket.emit(
        SOCKET_EVENTS.ROOM_STATE,
        this.buildRoomStateSnapshot(state, existingPlayer.playerId),
      );
      return;
    }

    if (state.phase !== "lobby") {
      socket.emit(SOCKET_EVENTS.ERROR, {
        message: "Game has already started",
      });
      return;
    }

    if (state.players.length >= state.settings.maxPlayers) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Room is full" });
      return;
    }

    const newPlayer: RoomPlayerState = {
      playerId: randomUUID(),
      userId: auth.isGuest ? null : auth.user.id,
      nickname,
      socketId: socket.id,
      score: 0,
      streak: 0,
      connected: true,
    };

    state.players.push(newPlayer);
    this.socketRoomMap.set(socket.id, roomCode);
    await socket.join(roomCode);
    await this.store.set(roomCode, state, this.roomTtlSec);

    socket.emit(
      SOCKET_EVENTS.ROOM_STATE,
      this.buildRoomStateSnapshot(state, newPlayer.playerId),
    );
    this.io.to(roomCode).emit(SOCKET_EVENTS.LOBBY_PLAYER_JOINED, {
      player: {
        playerId: newPlayer.playerId,
        userId: newPlayer.userId,
        nickname: newPlayer.nickname,
        score: newPlayer.score,
        streak: newPlayer.streak,
        connected: newPlayer.connected,
      },
      playerCount: state.players.length,
    });
  }

  private async handleKick(
    socket: Socket,
    auth: SocketAuthResult,
    raw: unknown,
  ): Promise<void> {
    if (auth.isGuest) {
      socket.emit(SOCKET_EVENTS.ERROR, {
        message: "Only the host can kick players",
      });
      return;
    }
    const parsed = KickPlayerInputSchema.safeParse(raw);
    if (!parsed.success) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Invalid kick payload" });
      return;
    }
    const state = await this.store.get(parsed.data.roomCode);
    if (!state || state.hostUserId !== auth.user.id) {
      socket.emit(SOCKET_EVENTS.ERROR, {
        message: "Only the room host can kick players",
      });
      return;
    }

    const idx = state.players.findIndex(
      (p) => p.playerId === parsed.data.playerId,
    );
    if (idx === -1) {
      return;
    }
    const [removed] = state.players.splice(idx, 1);
    await this.store.set(state.roomCode, state, this.roomTtlSec);

    if (removed?.socketId) {
      this.io.to(removed.socketId).emit(SOCKET_EVENTS.LOBBY_KICKED, {
        roomCode: state.roomCode,
      });
      const targetSocket = this.io.sockets.sockets.get(removed.socketId);
      await targetSocket?.leave(state.roomCode);
    }

    this.io.to(state.roomCode).emit(SOCKET_EVENTS.LOBBY_PLAYER_LEFT, {
      playerId: parsed.data.playerId,
      nickname: removed?.nickname ?? "",
      playerCount: state.players.length,
    });
  }

  private async handleStart(
    socket: Socket,
    auth: SocketAuthResult,
    raw: unknown,
  ): Promise<void> {
    if (auth.isGuest) {
      socket.emit(SOCKET_EVENTS.ERROR, {
        message: "Only authenticated hosts can start a game",
      });
      return;
    }
    const parsed = StartGameInputSchema.safeParse(raw);
    if (!parsed.success) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Invalid start payload" });
      return;
    }

    const state = await this.store.get(parsed.data.roomCode);
    if (!state || state.hostUserId !== auth.user.id) {
      socket.emit(SOCKET_EVENTS.ERROR, {
        message: "Only the room host can start the game",
      });
      return;
    }
    if (state.phase !== "lobby") {
      return;
    }

    state.phase = "countdown";
    const countdownMs = state.settings.countdownSec * 1000;
    await this.store.set(state.roomCode, state, this.roomTtlSec);

    this.io.to(state.roomCode).emit(SOCKET_EVENTS.LOBBY_COUNTDOWN, {
      countdownSec: state.settings.countdownSec,
      serverStartTs: Date.now(),
    });

    this.clearRoomTimer(state.roomCode);
    this.timers.set(
      state.roomCode,
      setTimeout(() => {
        void this.beginGame(state.roomCode);
      }, countdownMs),
    );
  }

  private async beginGame(roomCode: string): Promise<void> {
    const state = await this.store.get(roomCode);
    if (!state || state.phase !== "countdown") {
      return;
    }
    this.io.to(roomCode).emit(SOCKET_EVENTS.GAME_START_EVENT, {
      gameId: state.gameId,
      totalQuestions: state.questions.length,
    });
    await this.startQuestion(roomCode, 0);
  }

  private async startQuestion(
    roomCode: string,
    questionIndex: number,
  ): Promise<void> {
    const state = await this.store.get(roomCode);
    if (!state) return;

    const question = state.questions[questionIndex];
    if (!question) {
      await this.finishGame(roomCode);
      return;
    }

    const serverStartTs = Date.now();
    const durationMs = state.settings.questionTimeSec * 1000;

    state.phase = "question_active";
    state.currentQuestionIndex = questionIndex;
    state.questionStartTs = serverStartTs;
    state.durationMs = durationMs;
    state.answers[question.id] = state.answers[question.id] ?? {};
    await this.store.set(roomCode, state, this.roomTtlSec);

    this.io.to(roomCode).emit(SOCKET_EVENTS.QUESTION_START, {
      questionIndex,
      totalQuestions: state.questions.length,
      question: toPublicQuestion(question),
      serverStartTs,
      durationMs,
    });

    this.clearRoomTimer(roomCode);
    this.timers.set(
      roomCode,
      setTimeout(() => {
        void this.revealQuestion(roomCode);
      }, durationMs),
    );
  }

  private async handleAnswerSubmit(
    socket: Socket,
    raw: unknown,
  ): Promise<void> {
    const serverReceiveTs = Date.now();
    const parsed = SocketSubmitAnswerSchema.safeParse(raw);
    if (!parsed.success) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Invalid answer payload" });
      return;
    }

    const { roomCode, questionId, chosenIndex } = parsed.data;
    const state = await this.store.get(roomCode);
    if (!state) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Room not found" });
      return;
    }

    const player = state.players.find((p) => p.socketId === socket.id);
    if (!player) {
      socket.emit(SOCKET_EVENTS.ERROR, { message: "Player not in room" });
      return;
    }

    if (state.phase !== "question_active" || state.questionStartTs === null) {
      socket.emit(SOCKET_EVENTS.ANSWER_ACK, {
        questionId,
        accepted: false,
        reason: "question_not_active",
      });
      return;
    }

    const currentQuestion = state.questions[state.currentQuestionIndex];
    if (!currentQuestion || currentQuestion.id !== questionId) {
      socket.emit(SOCKET_EVENTS.ANSWER_ACK, {
        questionId,
        accepted: false,
        reason: "wrong_question",
      });
      return;
    }

    const responseMs = serverReceiveTs - state.questionStartTs;
    if (responseMs > state.durationMs) {
      socket.emit(SOCKET_EVENTS.ANSWER_ACK, {
        questionId,
        accepted: false,
        reason: "deadline_passed",
      });
      return;
    }

    const questionAnswers = state.answers[questionId] ?? {};
    if (questionAnswers[player.playerId]) {
      socket.emit(SOCKET_EVENTS.ANSWER_ACK, {
        questionId,
        accepted: false,
        reason: "already_answered",
      });
      return;
    }

    const isCorrect = chosenIndex === currentQuestion.correctIndex;
    const pointsAwarded = calculateQuestionScore({
      isCorrect,
      responseMs,
      durationMs: state.durationMs,
      priorStreak: player.streak,
    });

    if (isCorrect) {
      player.score += pointsAwarded;
      player.streak += 1;
    } else {
      player.streak = 0;
    }

    const record: PlayerAnswerRecord = {
      playerId: player.playerId,
      questionId,
      chosenIndex,
      isCorrect,
      responseMs,
      pointsAwarded,
    };
    questionAnswers[player.playerId] = record;
    state.answers[questionId] = questionAnswers;
    await this.store.set(roomCode, state, this.roomTtlSec);

    socket.emit(SOCKET_EVENTS.ANSWER_ACK, {
      questionId,
      accepted: true,
    });

    // Notify host of live answer distribution while question is active
    if (state.hostSocketId) {
      const liveDist: [number, number, number, number] = [0, 0, 0, 0];
      const allQAnswers = Object.values(questionAnswers);
      for (const ans of allQAnswers) {
        if (ans.chosenIndex >= 0 && ans.chosenIndex <= 3) {
          liveDist[ans.chosenIndex] = (liveDist[ans.chosenIndex] ?? 0) + 1;
        }
      }
      this.io.to(state.hostSocketId).emit(SOCKET_EVENTS.QUESTION_DISTRIBUTION, {
        questionId,
        distribution: liveDist,
        answeredCount: allQAnswers.length,
        totalConnected: state.players.filter((p) => p.connected).length,
      });
    }

    // Auto-advance when all connected players have answered
    const connectedPlayers = state.players.filter((p) => p.connected);
    const allAnswered =
      connectedPlayers.length > 0 &&
      connectedPlayers.every((p) => Boolean(questionAnswers[p.playerId]));

    if (allAnswered) {
      this.clearRoomTimer(roomCode);
      await this.revealQuestion(roomCode);
    }
  }

  private async revealQuestion(roomCode: string): Promise<void> {
    const state = await this.store.get(roomCode);
    if (!state || state.phase !== "question_active") {
      return;
    }

    const question = state.questions[state.currentQuestionIndex];
    if (!question) return;

    state.phase = "reveal";
    await this.store.set(roomCode, state, this.roomTtlSec);

    const distribution: [number, number, number, number] = [0, 0, 0, 0];
    const qAnswers = state.answers[question.id] ?? {};
    for (const ans of Object.values(qAnswers)) {
      const idx = ans.chosenIndex;
      if (idx >= 0 && idx <= 3) {
        distribution[idx] = (distribution[idx] ?? 0) + 1;
      }
    }

    // Reset streak for players who didn't answer
    for (const p of state.players) {
      if (!qAnswers[p.playerId]) {
        p.streak = 0;
      }
    }
    await this.store.set(roomCode, state, this.roomTtlSec);

    const revealPayload: QuestionRevealPayload = {
      questionId: question.id,
      correctIndex: question.correctIndex,
      explanation: question.explanation,
      sourceDocumentId: question.sourceDocumentId,
      sourceFilename: question.sourceFilename,
      sourcePage: question.sourcePage,
      sourceQuote: question.sourceQuote,
      distribution,
    };

    this.io.to(roomCode).emit(SOCKET_EVENTS.QUESTION_REVEAL, revealPayload);

    this.clearRoomTimer(roomCode);
    this.timers.set(
      roomCode,
      setTimeout(() => {
        void this.showLeaderboard(roomCode);
      }, this.revealMs),
    );
  }

  private async showLeaderboard(roomCode: string): Promise<void> {
    const state = await this.store.get(roomCode);
    if (!state || state.phase !== "reveal") {
      return;
    }

    state.phase = "leaderboard";
    await this.store.set(roomCode, state, this.roomTtlSec);

    const leaderboard = computeLeaderboard(state.players);
    const top10 = leaderboard.slice(0, 10);

    // Send personalized leaderboard to each player socket + top10 to host
    for (const player of state.players) {
      if (player.socketId) {
        const self =
          leaderboard.find((e) => e.playerId === player.playerId) ?? null;
        this.io.to(player.socketId).emit(SOCKET_EVENTS.LEADERBOARD_UPDATE, {
          top10,
          self,
        });
      }
    }
    if (state.hostSocketId) {
      this.io.to(state.hostSocketId).emit(SOCKET_EVENTS.LEADERBOARD_UPDATE, {
        top10,
        self: null,
      });
    }

    const nextIndex = state.currentQuestionIndex + 1;
    this.clearRoomTimer(roomCode);
    this.timers.set(
      roomCode,
      setTimeout(() => {
        if (nextIndex < state.questions.length) {
          void this.startQuestion(roomCode, nextIndex);
        } else {
          void this.finishGame(roomCode);
        }
      }, this.leaderboardMs),
    );
  }

  private async finishGame(roomCode: string): Promise<void> {
    const state = await this.store.get(roomCode);
    if (!state || state.phase === "finished") {
      return;
    }

    this.clearRoomTimer(roomCode);
    this.clearHostDisconnectTimer(roomCode);
    state.phase = "finished";
    await this.store.set(roomCode, state, 600);

    const leaderboard = computeLeaderboard(state.players);
    await this.persistence.persistFinishedGame(state, leaderboard);

    this.io.to(roomCode).emit(SOCKET_EVENTS.GAME_END, {
      gameId: state.gameId,
      roomCode: state.roomCode,
      leaderboard,
      reviewQuestions: state.questions,
    });
  }

  private async handleDisconnect(socket: Socket): Promise<void> {
    const roomCode = this.socketRoomMap.get(socket.id);
    this.socketRoomMap.delete(socket.id);
    if (!roomCode) return;

    const state = await this.store.get(roomCode);
    if (!state) return;

    if (state.hostSocketId === socket.id) {
      state.hostSocketId = null;
      if (state.phase !== "lobby" && state.phase !== "finished") {
        this.clearRoomTimer(roomCode);
        state.previousPhase = state.phase;
        state.phase = "paused";
        await this.store.set(roomCode, state, this.roomTtlSec);

        this.io.to(roomCode).emit(SOCKET_EVENTS.GAME_PAUSED, {
          reason: "host_disconnected",
          graceMs: this.hostPauseMs,
        });

        this.hostDisconnectTimers.set(
          roomCode,
          setTimeout(() => {
            void this.handleHostTimeout(roomCode);
          }, this.hostPauseMs),
        );
      } else {
        await this.store.set(roomCode, state, this.roomTtlSec);
      }
      return;
    }

    const player = state.players.find((p) => p.socketId === socket.id);
    if (player) {
      player.connected = false;
      player.socketId = null;
      await this.store.set(roomCode, state, this.roomTtlSec);
      this.io.to(roomCode).emit(SOCKET_EVENTS.LOBBY_PLAYER_LEFT, {
        playerId: player.playerId,
        nickname: player.nickname,
        playerCount: state.players.filter((p) => p.connected).length,
      });
    }
  }

  private async handleHostTimeout(roomCode: string): Promise<void> {
    const state = await this.store.get(roomCode);
    if (!state || state.phase !== "paused") {
      return;
    }

    const replacement = state.players.find(
      (p) => p.connected && p.userId !== null,
    );
    if (replacement && replacement.userId) {
      state.hostUserId = replacement.userId;
      state.hostSocketId = replacement.socketId;
      state.phase = state.previousPhase ?? "lobby";
      state.previousPhase = undefined;
      await this.store.set(roomCode, state, this.roomTtlSec);
      this.io.to(roomCode).emit(SOCKET_EVENTS.GAME_RESUMED, {
        phase: state.phase,
        newHostUserId: replacement.userId,
      });
      return;
    }

    await this.finishGame(roomCode);
  }

  private buildRoomStateSnapshot(
    state: RoomState,
    playerId?: string,
  ): Record<string, unknown> {
    const currentQuestion =
      state.currentQuestionIndex >= 0
        ? state.questions[state.currentQuestionIndex]
        : undefined;

    return {
      gameId: state.gameId,
      roomCode: state.roomCode,
      phase: state.phase,
      playerId: playerId ?? null,
      players: state.players.map((p) => ({
        playerId: p.playerId,
        userId: p.userId,
        nickname: p.nickname,
        score: p.score,
        streak: p.streak,
        connected: p.connected,
      })),
      currentQuestionIndex: state.currentQuestionIndex,
      totalQuestions: state.questions.length,
      question:
        state.phase === "question_active" && currentQuestion
          ? toPublicQuestion(currentQuestion)
          : null,
      serverStartTs: state.questionStartTs,
      durationMs: state.durationMs,
    };
  }
}
