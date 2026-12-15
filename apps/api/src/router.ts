import { randomUUID } from "node:crypto";
import {
  CreateRoomInputSchema,
  GenerateQuizInputSchema,
  HealthResponseSchema,
  RoomCodeSchema,
  UpdateQuestionInputSchema,
} from "@notearena/shared";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { env } from "./config/env.js";
import { db } from "./db/index.js";
import {
  documents,
  gamePlayers,
  games,
  questions,
  quizSets,
} from "./db/schema.js";
import { getGameEngine } from "./game/instance.js";
import { inngest } from "./inngest/client.js";
import { checkRateLimit, getRedis } from "./lib/redis.js";
import { protectedProcedure, publicProcedure, router } from "./trpc.js";

const UuidInputSchema = z.object({ id: z.string().uuid() });

export const appRouter = router({
  health: publicProcedure.output(HealthResponseSchema).query(() => ({
    status: "ok",
    service: "api",
    timestamp: new Date().toISOString(),
  })),

  auth: router({
    me: publicProcedure.query(({ ctx }) => ctx.user),
  }),

  documents: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      return db
        .select()
        .from(documents)
        .where(eq(documents.ownerId, ctx.user.id))
        .orderBy(desc(documents.createdAt));
    }),

    delete: protectedProcedure
      .input(UuidInputSchema)
      .mutation(async ({ ctx, input }) => {
        const deleted = await db
          .delete(documents)
          .where(
            and(
              eq(documents.id, input.id),
              eq(documents.ownerId, ctx.user.id),
            ),
          )
          .returning({ id: documents.id });

        if (deleted.length === 0) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Document not found",
          });
        }
        return { deletedId: input.id };
      }),
  }),

  quiz: router({
    generate: protectedProcedure
      .input(GenerateQuizInputSchema)
      .mutation(async ({ ctx, input }) => {
        const limitResult = await checkRateLimit(
          getRedis(),
          `ratelimit:quiz-gen:${ctx.user.id}`,
          env.GENERATION_RATE_LIMIT_MAX,
          env.GENERATION_RATE_LIMIT_WINDOW_SEC,
        );
        if (!limitResult.allowed) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `Rate limit exceeded: max ${limitResult.limit} generations per ${env.GENERATION_RATE_LIMIT_WINDOW_SEC}s`,
          });
        }

        const ownedDocs = await db
          .select({ id: documents.id, status: documents.status })
          .from(documents)
          .where(
            and(
              inArray(documents.id, input.documentIds),
              eq(documents.ownerId, ctx.user.id),
            ),
          );

        if (ownedDocs.length !== input.documentIds.length) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "One or more documentIds were not found",
          });
        }

        const unready = ownedDocs.filter((d) => d.status !== "ready");
        if (unready.length > 0) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "All selected documents must finish ingesting before generating a quiz",
          });
        }

        const quizSetId = randomUUID();
        await db.insert(quizSets).values({
          id: quizSetId,
          ownerId: ctx.user.id,
          title: input.title,
          documentIds: input.documentIds,
          difficulty: input.difficulty,
        });

        await inngest.send({
          name: "quiz/generate.requested",
          data: {
            quizSetId,
            userId: ctx.user.id,
            documentIds: input.documentIds,
            questionCount: input.questionCount,
            difficulty: input.difficulty,
            topic: input.topic,
          },
        });

        return { quizSetId, status: "queued" as const };
      }),

    list: protectedProcedure.query(async ({ ctx }) => {
      return db
        .select()
        .from(quizSets)
        .where(eq(quizSets.ownerId, ctx.user.id))
        .orderBy(desc(quizSets.createdAt));
    }),

    getById: protectedProcedure
      .input(UuidInputSchema)
      .query(async ({ ctx, input }) => {
        const [quizSet] = await db
          .select()
          .from(quizSets)
          .where(
            and(
              eq(quizSets.id, input.id),
              eq(quizSets.ownerId, ctx.user.id),
            ),
          );

        if (!quizSet) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Quiz set not found",
          });
        }

        const quizQuestions = await db
          .select()
          .from(questions)
          .where(eq(questions.quizSetId, quizSet.id));

        return {
          ...quizSet,
          questions: quizQuestions,
        };
      }),

    updateQuestion: protectedProcedure
      .input(UpdateQuestionInputSchema)
      .mutation(async ({ ctx, input }) => {
        const [existing] = await db
          .select({
            id: questions.id,
            ownerId: quizSets.ownerId,
          })
          .from(questions)
          .innerJoin(quizSets, eq(questions.quizSetId, quizSets.id))
          .where(eq(questions.id, input.questionId));

        if (!existing || existing.ownerId !== ctx.user.id) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Question not found",
          });
        }

        if (input.options) {
          const unique = new Set(
            input.options.map((o) => o.trim().toLowerCase()),
          );
          if (unique.size !== 4) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "All 4 options must be unique",
            });
          }
        }

        const [updated] = await db
          .update(questions)
          .set({
            ...(input.text !== undefined ? { text: input.text } : {}),
            ...(input.options !== undefined ? { options: input.options } : {}),
            ...(input.correctIndex !== undefined
              ? { correctIndex: input.correctIndex }
              : {}),
            ...(input.explanation !== undefined
              ? { explanation: input.explanation }
              : {}),
          })
          .where(eq(questions.id, input.questionId))
          .returning();

        return updated;
      }),

    deleteQuestion: protectedProcedure
      .input(UuidInputSchema)
      .mutation(async ({ ctx, input }) => {
        const [existing] = await db
          .select({
            id: questions.id,
            ownerId: quizSets.ownerId,
          })
          .from(questions)
          .innerJoin(quizSets, eq(questions.quizSetId, quizSets.id))
          .where(eq(questions.id, input.id));

        if (!existing || existing.ownerId !== ctx.user.id) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Question not found",
          });
        }

        await db.delete(questions).where(eq(questions.id, input.id));
        return { deletedId: input.id };
      }),
  }),

  games: router({
    create: protectedProcedure
      .input(CreateRoomInputSchema)
      .mutation(async ({ ctx, input }) => {
        try {
          return await getGameEngine().createRoom({
            quizSetId: input.quizSetId,
            hostUserId: ctx.user.id,
            settings: input.settings,
          });
        } catch (error: unknown) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Failed to create room",
          });
        }
      }),

    getReview: publicProcedure
      .input(z.object({ roomCode: RoomCodeSchema }))
      .query(async ({ input }) => {
        const [game] = await db
          .select()
          .from(games)
          .where(eq(games.roomCode, input.roomCode));

        if (!game) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Game not found",
          });
        }

        if (game.status !== "finished") {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Review is only available after the game finishes",
          });
        }

        const [players, reviewQuestions] = await Promise.all([
          db
            .select()
            .from(gamePlayers)
            .where(eq(gamePlayers.gameId, game.id)),
          db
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
            .where(eq(questions.quizSetId, game.quizSetId)),
        ]);

        return {
          game,
          players: players.sort(
            (a, b) => (a.finalRank ?? 999) - (b.finalRank ?? 999),
          ),
          questions: reviewQuestions,
        };
      }),
  }),
});

export type AppRouter = typeof appRouter;
