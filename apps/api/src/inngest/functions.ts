import { readFile, unlink } from "node:fs/promises";
import { basename } from "node:path";
import type { Difficulty } from "@notearena/shared";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { chunks, documents, questions } from "../db/schema.js";
import { env } from "../config/env.js";
import { embedText, generateQuestionFromChunk } from "../lib/gemini.js";
import { progressHub } from "../lib/progress.js";
import {
  deduplicateQuestions,
  type SelectableChunk,
  selectDiverseChunks,
  validateCandidateQuestion,
} from "../lib/quiz-logic.js";
import { inngest } from "./client.js";

interface DocumentUploadedEventData {
  documentId: string;
  filePath: string;
  filename: string;
  mimeType: string;
}

interface QuizGenerateEventData {
  quizSetId: string;
  userId: string;
  documentIds: string[];
  questionCount: number;
  difficulty: Difficulty;
  topic?: string | undefined;
}

export const ingestDocumentFn = inngest.createFunction(
  {
    id: "ingest-document",
    retries: 3,
    onFailure: async ({ event }) => {
      const data = event.data.event.data as DocumentUploadedEventData;
      await db
        .update(documents)
        .set({ status: "failed" })
        .where(eq(documents.id, data.documentId));

      progressHub.publish({
        documentId: data.documentId,
        status: "failed",
        stage: "failed",
        pageCount: 0,
        chunkCount: 0,
        error: event.data.error.message,
      });
    },
  },
  { event: "document/uploaded" },
  async ({ event, step }) => {
    const data = event.data as DocumentUploadedEventData;

    await step.run("mark-processing", async () => {
      await db
        .update(documents)
        .set({ status: "processing" })
        .where(eq(documents.id, data.documentId));
    });

    const result = await step.run("call-ingest-service", async () => {
      const fileBuffer = await readFile(data.filePath);
      const form = new FormData();
      form.append(
        "file",
        new Blob([fileBuffer], { type: data.mimeType }),
        basename(data.filename),
      );
      form.append("document_id", data.documentId);
      form.append(
        "callback_url",
        `${env.API_PUBLIC_URL}/api/ingest-callback`,
      );
      form.append("callback_secret", env.INGEST_CALLBACK_SECRET);
      form.append("persist", "true");

      const response = await fetch(`${env.INGEST_URL}/ingest`, {
        method: "POST",
        body: form,
      });

      if (!response.ok) {
        const bodyText = await response.text();
        throw new Error(
          `Ingest service returned ${response.status}: ${bodyText}`,
        );
      }

      return (await response.json()) as {
        page_count: number;
        chunk_count: number;
      };
    });

    await step.run("cleanup-staged-file", async () => {
      await unlink(data.filePath).catch(() => undefined);
    });

    return result;
  },
);

export const generateQuizFn = inngest.createFunction(
  {
    id: "generate-quiz",
    retries: 2,
  },
  { event: "quiz/generate.requested" },
  async ({ event, step }) => {
    const data = event.data as QuizGenerateEventData;

    const candidateChunks = await step.run("select-source-chunks", async () => {
      const fetchLimit = Math.min(60, data.questionCount * 3);

      if (data.topic) {
        const topicVector = await embedText(data.topic);
        const vectorLiteral = `[${topicVector.join(",")}]`;
        const rows = await db
          .select({
            id: chunks.id,
            documentId: chunks.documentId,
            pageNumber: chunks.pageNumber,
            content: chunks.content,
            embedding: chunks.embedding,
          })
          .from(chunks)
          .where(
            and(
              inArray(chunks.documentId, data.documentIds),
              isNotNull(chunks.embedding),
            ),
          )
          .orderBy(sql`${chunks.embedding} <=> ${vectorLiteral}::vector`)
          .limit(fetchLimit);

        return rows;
      }

      const allChunks = await db
        .select({
          id: chunks.id,
          documentId: chunks.documentId,
          pageNumber: chunks.pageNumber,
          content: chunks.content,
          embedding: chunks.embedding,
        })
        .from(chunks)
        .where(inArray(chunks.documentId, data.documentIds));

      return selectDiverseChunks(
        allChunks as SelectableChunk[],
        Math.min(allChunks.length, data.questionCount + 5),
      );
    });

    const generated = await step.run(
      "generate-and-validate-questions",
      async () => {
        const accepted: Array<{
          text: string;
          options: [string, string, string, string];
          correctIndex: number;
          explanation: string;
          sourceDocumentId: string;
          sourcePage: number;
          sourceQuote: string;
          embedding: number[];
        }> = [];

        for (const chunk of candidateChunks) {
          if (accepted.length >= data.questionCount) {
            break;
          }
          if (chunk.content.trim().length < 30) {
            continue;
          }

          let retryReason: string | undefined;
          for (let attempt = 0; attempt <= 2; attempt++) {
            try {
              const candidate = await generateQuestionFromChunk({
                chunkContent: chunk.content,
                difficulty: data.difficulty,
                topic: data.topic,
                retryReason,
              });

              const check = validateCandidateQuestion(candidate, chunk.content);
              if (!check.valid) {
                retryReason = check.reason;
                continue;
              }

              const questionEmbedding = await embedText(candidate.question);
              accepted.push({
                text: candidate.question.trim(),
                options: [
                  candidate.options[0].trim(),
                  candidate.options[1].trim(),
                  candidate.options[2].trim(),
                  candidate.options[3].trim(),
                ],
                correctIndex: candidate.correct_index,
                explanation: candidate.explanation.trim(),
                sourceDocumentId: chunk.documentId,
                sourcePage: chunk.pageNumber,
                sourceQuote: candidate.source_quote.trim(),
                embedding: questionEmbedding,
              });
              break;
            } catch (error: unknown) {
              retryReason =
                error instanceof Error ? error.message : "Generation failed";
            }
          }
        }

        return deduplicateQuestions(accepted, 0.88).slice(
          0,
          data.questionCount,
        );
      },
    );

    await step.run("save-generated-questions", async () => {
      if (generated.length === 0) {
        return { savedCount: 0 };
      }

      await db.insert(questions).values(
        generated.map((q) => ({
          quizSetId: data.quizSetId,
          text: q.text,
          options: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
          sourceDocumentId: q.sourceDocumentId,
          sourcePage: q.sourcePage,
          sourceQuote: q.sourceQuote,
          difficulty: data.difficulty,
        })),
      );

      return { savedCount: generated.length };
    });

    return {
      quizSetId: data.quizSetId,
      questionCount: generated.length,
    };
  },
);

export const inngestFunctions = [ingestDocumentFn, generateQuizFn];
