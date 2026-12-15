import { GoogleGenAI, Type } from "@google/genai";
import {
  type Difficulty,
  type GeneratedQuestionCandidate,
  GeneratedQuestionCandidateSchema,
} from "@notearena/shared";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

const clientCache = new Map<string, GoogleGenAI>();
let currentKeyIndex = 0;

export function getGeminiApiKeys(): string[] {
  const fromList = env.GEMINI_API_KEYS.split(",")
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
  const combined = env.GEMINI_API_KEY.trim()
    ? [env.GEMINI_API_KEY.trim(), ...fromList]
    : fromList;
  return Array.from(new Set(combined));
}

function getClientForKey(apiKey: string): GoogleGenAI {
  let client = clientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey });
    clientCache.set(apiKey, client);
  }
  return client;
}

export async function withGeminiRotation<T>(
  keys: string[],
  operation: (client: GoogleGenAI, keyIndex: number) => Promise<T>,
): Promise<T> {
  if (keys.length === 0) {
    throw new Error(
      "GEMINI_API_KEY or GEMINI_API_KEYS is not configured in environment",
    );
  }

  let lastError: unknown;
  const startIndex = currentKeyIndex % keys.length;

  for (let offset = 0; offset < keys.length; offset++) {
    const idx = (startIndex + offset) % keys.length;
    const key = keys[idx];
    if (!key) continue;

    try {
      const result = await operation(getClientForKey(key), idx);
      currentKeyIndex = idx;
      return result;
    } catch (error: unknown) {
      lastError = error;
      const nextIdx = (idx + 1) % keys.length;
      currentKeyIndex = nextIdx;
      logger.warn("Gemini API call failed; rotating API key", {
        failedKeyIndex: idx,
        nextKeyIndex: nextIdx,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("All Gemini API keys failed");
}

export async function embedText(text: string): Promise<number[]> {
  const keys = getGeminiApiKeys();
  return withGeminiRotation(keys, async (ai) => {
    const res = await ai.models.embedContent({
      model: env.GEMINI_EMBEDDING_MODEL,
      contents: text,
      config: { outputDimensionality: 768 },
    });
    const values = res.embeddings?.[0]?.values;
    if (!values || values.length === 0) {
      throw new Error("Gemini returned an empty embedding vector");
    }
    return values;
  });
}

const QUESTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING },
    options: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    correct_index: { type: Type.INTEGER },
    explanation: { type: Type.STRING },
    source_quote: { type: Type.STRING },
  },
  required: [
    "question",
    "options",
    "correct_index",
    "explanation",
    "source_quote",
  ],
};

export async function generateQuestionFromChunk(params: {
  chunkContent: string;
  difficulty: Difficulty;
  topic?: string | undefined;
  retryReason?: string | undefined;
}): Promise<GeneratedQuestionCandidate> {
  const topicLine = params.topic
    ? `Focus the question on the topic: "${params.topic}".`
    : "";
  const retryLine = params.retryReason
    ? `Previous attempt was rejected because: ${params.retryReason}. Fix this strictly.`
    : "";

  const prompt = [
    "You are an expert educator writing a multiple-choice quiz question.",
    `Difficulty: ${params.difficulty}.`,
    topicLine,
    retryLine,
    "",
    "STRICT RULES:",
    "1. Use ONLY facts explicitly stated in the SOURCE TEXT below.",
    "2. Write a question that CANNOT be answered accurately without reading the source text.",
    "3. Provide exactly 4 options of similar length and tone.",
    "4. Exactly ONE option must be correct; the other 3 must be plausible distractors.",
    '5. NEVER use "All of the above" or "None of the above" as an option.',
    "6. `correct_index` must be an integer 0, 1, 2, or 3.",
    "7. `source_quote` must be a verbatim quote copied directly from the SOURCE TEXT that proves the answer.",
    "",
    "SOURCE TEXT:",
    params.chunkContent,
  ]
    .filter(Boolean)
    .join("\n");

  const keys = getGeminiApiKeys();
  return withGeminiRotation(keys, async (ai) => {
    const response = await ai.models.generateContent({
      model: env.GEMINI_GENERATION_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: QUESTION_RESPONSE_SCHEMA,
        temperature: 0.3,
      },
    });

    const rawText = response.text;
    if (!rawText) {
      throw new Error("Gemini returned empty response text");
    }

    const parsedJson: unknown = JSON.parse(rawText);
    return GeneratedQuestionCandidateSchema.parse(parsedJson);
  });
}
