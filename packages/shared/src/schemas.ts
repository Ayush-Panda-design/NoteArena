import { z } from "zod";

export const DocumentStatusSchema = z.enum([
  "pending",
  "processing",
  "ready",
  "failed",
]);

export const DifficultySchema = z.enum(["easy", "medium", "hard"]);

export const GameStatusSchema = z.enum(["lobby", "live", "finished"]);

export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/, "Room code must be 6 alphanumeric characters");

export const QuestionOptionsSchema = z.tuple([
  z.string().min(1),
  z.string().min(1),
  z.string().min(1),
  z.string().min(1),
]);

export const GameSettingsSchema = z.object({
  questionTimeSec: z.number().int().min(5).max(120).default(20),
  countdownSec: z.number().int().min(3).max(15).default(5),
  maxPlayers: z.number().int().min(2).max(100).default(30),
});

export const UserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().min(1).max(120),
  avatar: z.string().url().nullable(),
  createdAt: z.coerce.date(),
});

export const DocumentSchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().uuid(),
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  status: DocumentStatusSchema,
  pageCount: z.number().int().nonnegative(),
  createdAt: z.coerce.date(),
});

export const QuizSetSchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().uuid(),
  title: z.string().min(1).max(200),
  documentIds: z.array(z.string().uuid()),
  difficulty: DifficultySchema,
  createdAt: z.coerce.date(),
});

/**
 * Client-safe question payload sent during active play.
 * Never includes `correctIndex`, `explanation`, or source citation before reveal.
 */
export const QuestionPublicSchema = z.object({
  id: z.string().uuid(),
  quizSetId: z.string().uuid(),
  text: z.string().min(1),
  options: QuestionOptionsSchema,
  difficulty: DifficultySchema,
});

/**
 * Full question payload sent only on reveal and post-game review.
 */
export const QuestionRevealSchema = QuestionPublicSchema.extend({
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(1),
  sourceDocumentId: z.string().uuid(),
  sourcePage: z.number().int().positive(),
  sourceQuote: z.string().min(1),
});

export const GameSchema = z.object({
  id: z.string().uuid(),
  quizSetId: z.string().uuid(),
  hostId: z.string().uuid(),
  roomCode: RoomCodeSchema,
  status: GameStatusSchema,
  settings: GameSettingsSchema,
  startedAt: z.coerce.date().nullable(),
  endedAt: z.coerce.date().nullable(),
});

export const GamePlayerSchema = z.object({
  id: z.string().uuid(),
  gameId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  nickname: z.string().min(1).max(32),
  finalScore: z.number().int().nonnegative(),
  finalRank: z.number().int().positive().nullable(),
});

export const GameAnswerSchema = z.object({
  id: z.string().uuid(),
  gameId: z.string().uuid(),
  playerId: z.string().uuid(),
  questionId: z.string().uuid(),
  chosenIndex: z.number().int().min(0).max(3),
  isCorrect: z.boolean(),
  responseMs: z.number().int().nonnegative(),
  pointsAwarded: z.number().int().nonnegative(),
});

export const CreateRoomInputSchema = z.object({
  quizSetId: z.string().uuid(),
  settings: GameSettingsSchema.optional(),
});

export const JoinRoomInputSchema = z.object({
  roomCode: RoomCodeSchema,
  nickname: z.string().trim().min(1).max(32),
});

export const SubmitAnswerInputSchema = z.object({
  gameId: z.string().uuid(),
  questionId: z.string().uuid(),
  chosenIndex: z.number().int().min(0).max(3),
});

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string().min(1),
  timestamp: z.string().datetime(),
});

export const IngestStageSchema = z.enum([
  "parsing",
  "chunking",
  "embedding",
  "ready",
  "failed",
]);

export const DocumentProgressEventSchema = z.object({
  documentId: z.string().uuid(),
  status: z.enum(["processing", "ready", "failed"]),
  stage: IngestStageSchema,
  pageCount: z.number().int().nonnegative().default(0),
  chunkCount: z.number().int().nonnegative().default(0),
  error: z.string().nullable().optional(),
});

export const GenerateQuizInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  documentIds: z.array(z.string().uuid()).min(1).max(10),
  questionCount: z.number().int().min(5).max(30).default(10),
  difficulty: DifficultySchema.default("medium"),
  topic: z.string().trim().min(1).max(200).optional(),
});

export const GeneratedQuestionCandidateSchema = z.object({
  question: z.string().min(1),
  options: QuestionOptionsSchema,
  correct_index: z.number().int().min(0).max(3),
  explanation: z.string().min(1),
  source_quote: z.string().min(1),
});

export const UpdateQuestionInputSchema = z.object({
  questionId: z.string().uuid(),
  text: z.string().trim().min(1).optional(),
  options: QuestionOptionsSchema.optional(),
  correctIndex: z.number().int().min(0).max(3).optional(),
  explanation: z.string().trim().min(1).optional(),
});

export const SignupInputSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(8).max(128),
});

export const LoginInputSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1).max(128),
});

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  avatar: z.string().nullable(),
});

export function sanitizeNickname(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const GuestNicknameSchema = z
  .string()
  .transform(sanitizeNickname)
  .pipe(
    z
      .string()
      .min(1, "Nickname is required")
      .max(32, "Nickname must be 32 characters or less"),
  );

export const GamePhaseSchema = z.enum([
  "lobby",
  "countdown",
  "question_active",
  "reveal",
  "leaderboard",
  "paused",
  "finished",
]);

export const KickPlayerInputSchema = z.object({
  roomCode: RoomCodeSchema,
  playerId: z.string().uuid(),
});

export const StartGameInputSchema = z.object({
  roomCode: RoomCodeSchema,
});

export const SocketSubmitAnswerSchema = z.object({
  roomCode: RoomCodeSchema,
  questionId: z.string().uuid(),
  chosenIndex: z.number().int().min(0).max(3),
});

export const LobbyPlayerSchema = z.object({
  playerId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  nickname: z.string(),
  score: z.number().int().nonnegative(),
  streak: z.number().int().nonnegative(),
  connected: z.boolean(),
});

export const QuestionStartPayloadSchema = z.object({
  questionIndex: z.number().int().nonnegative(),
  totalQuestions: z.number().int().positive(),
  question: QuestionPublicSchema,
  serverStartTs: z.number().int().positive(),
  durationMs: z.number().int().positive(),
});

export const AnswerAckPayloadSchema = z.object({
  questionId: z.string().uuid(),
  accepted: z.boolean(),
  reason: z.string().optional(),
});

export const QuestionRevealPayloadSchema = z.object({
  questionId: z.string().uuid(),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string(),
  sourceDocumentId: z.string().uuid(),
  sourceFilename: z.string(),
  sourcePage: z.number().int().positive(),
  sourceQuote: z.string(),
  distribution: z.tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
  ]),
});

export const LeaderboardEntrySchema = z.object({
  playerId: z.string().uuid(),
  nickname: z.string(),
  score: z.number().int().nonnegative(),
  rank: z.number().int().positive(),
  streak: z.number().int().nonnegative(),
});

export const LeaderboardUpdatePayloadSchema = z.object({
  top10: z.array(LeaderboardEntrySchema),
  self: LeaderboardEntrySchema.nullable(),
});
