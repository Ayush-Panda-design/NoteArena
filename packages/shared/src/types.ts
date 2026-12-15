import type { z } from "zod";
import type {
  AnswerAckPayloadSchema,
  AuthUserSchema,
  CreateRoomInputSchema,
  DifficultySchema,
  DocumentProgressEventSchema,
  DocumentSchema,
  DocumentStatusSchema,
  GameAnswerSchema,
  GamePhaseSchema,
  GamePlayerSchema,
  GameSchema,
  GameSettingsSchema,
  GameStatusSchema,
  GeneratedQuestionCandidateSchema,
  GenerateQuizInputSchema,
  HealthResponseSchema,
  IngestStageSchema,
  JoinRoomInputSchema,
  KickPlayerInputSchema,
  LeaderboardEntrySchema,
  LeaderboardUpdatePayloadSchema,
  LobbyPlayerSchema,
  LoginInputSchema,
  QuestionOptionsSchema,
  QuestionPublicSchema,
  QuestionRevealPayloadSchema,
  QuestionRevealSchema,
  QuestionStartPayloadSchema,
  QuizSetSchema,
  SignupInputSchema,
  SocketSubmitAnswerSchema,
  SubmitAnswerInputSchema,
  UpdateQuestionInputSchema,
  UserSchema,
} from "./schemas.js";

export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;
export type Difficulty = z.infer<typeof DifficultySchema>;
export type GameStatus = z.infer<typeof GameStatusSchema>;
export type QuestionOptions = z.infer<typeof QuestionOptionsSchema>;
export type GameSettings = z.infer<typeof GameSettingsSchema>;
export type IngestStage = z.infer<typeof IngestStageSchema>;

export type User = z.infer<typeof UserSchema>;
export type Document = z.infer<typeof DocumentSchema>;
export type QuizSet = z.infer<typeof QuizSetSchema>;
export type QuestionPublic = z.infer<typeof QuestionPublicSchema>;
export type QuestionReveal = z.infer<typeof QuestionRevealSchema>;
export type Game = z.infer<typeof GameSchema>;
export type GamePlayer = z.infer<typeof GamePlayerSchema>;
export type GameAnswer = z.infer<typeof GameAnswerSchema>;

export type CreateRoomInput = z.infer<typeof CreateRoomInputSchema>;
export type JoinRoomInput = z.infer<typeof JoinRoomInputSchema>;
export type SubmitAnswerInput = z.infer<typeof SubmitAnswerInputSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type DocumentProgressEvent = z.infer<typeof DocumentProgressEventSchema>;
export type GenerateQuizInput = z.infer<typeof GenerateQuizInputSchema>;
export type GeneratedQuestionCandidate = z.infer<
  typeof GeneratedQuestionCandidateSchema
>;
export type UpdateQuestionInput = z.infer<typeof UpdateQuestionInputSchema>;
export type SignupInput = z.infer<typeof SignupInputSchema>;
export type LoginInput = z.infer<typeof LoginInputSchema>;
export type AuthUser = z.infer<typeof AuthUserSchema>;
export type GamePhase = z.infer<typeof GamePhaseSchema>;
export type LobbyPlayer = z.infer<typeof LobbyPlayerSchema>;
export type QuestionStartPayload = z.infer<typeof QuestionStartPayloadSchema>;
export type AnswerAckPayload = z.infer<typeof AnswerAckPayloadSchema>;
export type QuestionRevealPayload = z.infer<typeof QuestionRevealPayloadSchema>;
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;
export type LeaderboardUpdatePayload = z.infer<
  typeof LeaderboardUpdatePayloadSchema
>;
export type SocketSubmitAnswerInput = z.infer<typeof SocketSubmitAnswerSchema>;
export type KickPlayerInput = z.infer<typeof KickPlayerInputSchema>;
