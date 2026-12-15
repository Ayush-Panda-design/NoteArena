import { GoogleGenAI, Type } from "@google/genai";
import {
  type Difficulty,
  type GeneratedQuestionCandidate,
  GeneratedQuestionCandidateSchema,
} from "@notearena/shared";
import { env } from "../config/env.js";

let client: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (!env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured in environment");
  }
  if (!client) {
    client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return client;
}

export async function embedText(text: string): Promise<number[]> {
  const ai = getGeminiClient();
  const res = await ai.models.embedContent({
    model: env.GEMINI_EMBEDDING_MODEL,
    contents: text,
  });
  const values = res.embeddings?.[0]?.values;
  if (!values || values.length === 0) {
    throw new Error("Gemini returned an empty embedding vector");
  }
  return values;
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
  const ai = getGeminiClient();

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
}
