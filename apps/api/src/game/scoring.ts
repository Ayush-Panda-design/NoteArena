import { randomInt } from "node:crypto";

// Unambiguous alphanumeric characters (excludes 0, O, 1, I)
const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export interface ScoreCalculationInput {
  isCorrect: boolean;
  responseMs: number;
  durationMs: number;
  priorStreak: number;
}

/**
 * Computes points for a single answer:
 * - Wrong or late answers score 0.
 * - Correct answers earn 1000 base points scaled linearly down to 500 at the deadline.
 * - Consecutive correct answers add +10% per prior streak, capped at +50%.
 */
export function calculateQuestionScore(input: ScoreCalculationInput): number {
  if (!input.isCorrect || input.durationMs <= 0) {
    return 0;
  }
  if (input.responseMs < 0 || input.responseMs > input.durationMs) {
    return 0;
  }

  const remainingRatio = Math.max(
    0,
    Math.min(1, (input.durationMs - input.responseMs) / input.durationMs),
  );
  const basePoints = Math.round(500 + 500 * remainingRatio);
  const streakMultiplier = Math.min(0.5, Math.max(0, input.priorStreak) * 0.1);

  return Math.round(basePoints * (1 + streakMultiplier));
}
