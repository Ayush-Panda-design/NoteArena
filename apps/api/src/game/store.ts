import type {
  Difficulty,
  GamePhase,
  GameSettings,
  QuestionOptions,
} from "@notearena/shared";
import type { Redis } from "ioredis";

export interface ServerQuestion {
  id: string;
  quizSetId: string;
  text: string;
  options: QuestionOptions;
  correctIndex: number;
  explanation: string;
  sourceDocumentId: string;
  sourceFilename: string;
  sourcePage: number;
  sourceQuote: string;
  difficulty: Difficulty;
}

export interface RoomPlayerState {
  playerId: string;
  userId: string | null;
  nickname: string;
  socketId: string | null;
  score: number;
  streak: number;
  connected: boolean;
}

export interface PlayerAnswerRecord {
  playerId: string;
  questionId: string;
  chosenIndex: number;
  isCorrect: boolean;
  responseMs: number;
  pointsAwarded: number;
}

export interface RoomState {
  gameId: string;
  roomCode: string;
  quizSetId: string;
  hostUserId: string;
  hostSocketId: string | null;
  phase: GamePhase;
  previousPhase?: GamePhase | undefined;
  settings: GameSettings;
  questions: ServerQuestion[];
  currentQuestionIndex: number;
  questionStartTs: number | null;
  durationMs: number;
  players: RoomPlayerState[];
  answers: Record<string, Record<string, PlayerAnswerRecord>>;
}

export interface RoomStateStore {
  get(roomCode: string): Promise<RoomState | null>;
  set(roomCode: string, state: RoomState, ttlSec: number): Promise<void>;
  delete(roomCode: string): Promise<void>;
}

const ROOM_KEY_PREFIX = "notearena:room:";

export class RedisRoomStore implements RoomStateStore {
  constructor(private readonly redis: Redis) {}

  async get(roomCode: string): Promise<RoomState | null> {
    const raw = await this.redis.get(`${ROOM_KEY_PREFIX}${roomCode}`);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as RoomState;
  }

  async set(roomCode: string, state: RoomState, ttlSec: number): Promise<void> {
    await this.redis.set(
      `${ROOM_KEY_PREFIX}${roomCode}`,
      JSON.stringify(state),
      "EX",
      ttlSec,
    );
  }

  async delete(roomCode: string): Promise<void> {
    await this.redis.del(`${ROOM_KEY_PREFIX}${roomCode}`);
  }
}

export class InMemoryRoomStore implements RoomStateStore {
  private readonly store = new Map<
    string,
    { state: RoomState; expiresAt: number }
  >();

  async get(roomCode: string): Promise<RoomState | null> {
    const entry = this.store.get(roomCode);
    if (!entry) {
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(roomCode);
      return null;
    }
    return structuredClone(entry.state);
  }

  async set(roomCode: string, state: RoomState, ttlSec: number): Promise<void> {
    this.store.set(roomCode, {
      state: structuredClone(state),
      expiresAt: Date.now() + ttlSec * 1000,
    });
  }

  async delete(roomCode: string): Promise<void> {
    this.store.delete(roomCode);
  }
}
