import type { z } from "zod";
import type {
  CreateRoomInputSchema,
  DifficultySchema,
  DocumentSchema,
  DocumentStatusSchema,
  GameAnswerSchema,
  GamePlayerSchema,
  GameSchema,
  GameSettingsSchema,
  GameStatusSchema,
  HealthResponseSchema,
  JoinRoomInputSchema,
  QuestionOptionsSchema,
  QuestionPublicSchema,
  QuestionRevealSchema,
  QuizSetSchema,
  SubmitAnswerInputSchema,
  UserSchema,
} from "./schemas.js";

export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;
export type Difficulty = z.infer<typeof DifficultySchema>;
export type GameStatus = z.infer<typeof GameStatusSchema>;
export type QuestionOptions = z.infer<typeof QuestionOptionsSchema>;
export type GameSettings = z.infer<typeof GameSettingsSchema>;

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
