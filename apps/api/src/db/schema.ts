import type { GameSettings, QuestionOptions } from "@notearena/shared";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core";

export const documentStatusEnum = pgEnum("document_status", [
  "pending",
  "processing",
  "ready",
  "failed",
]);

export const difficultyEnum = pgEnum("difficulty", [
  "easy",
  "medium",
  "hard",
]);

export const gameStatusEnum = pgEnum("game_status", [
  "lobby",
  "live",
  "finished",
]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  avatar: text("avatar"),
  passwordHash: text("password_hash"),
  googleId: text("google_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    status: documentStatusEnum("status").default("pending").notNull(),
    pageCount: integer("page_count").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("documents_owner_id_idx").on(table.ownerId)],
);

export const chunks = pgTable(
  "chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    pageNumber: integer("page_number").notNull(),
    section: text("section"),
    chunkIndex: integer("chunk_index").notNull(),
    embedding: vector("embedding", { dimensions: 768 }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
  },
  (table) => [
    index("chunks_document_id_idx").on(table.documentId),
    index("chunks_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
  ],
);

export const quizSets = pgTable(
  "quiz_sets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    documentIds: uuid("document_ids").array().notNull(),
    difficulty: difficultyEnum("difficulty").default("medium").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("quiz_sets_owner_id_idx").on(table.ownerId)],
);

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    quizSetId: uuid("quiz_set_id")
      .notNull()
      .references(() => quizSets.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    options: jsonb("options").$type<QuestionOptions>().notNull(),
    correctIndex: integer("correct_index").notNull(),
    explanation: text("explanation").notNull(),
    sourceDocumentId: uuid("source_document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    sourcePage: integer("source_page").notNull(),
    sourceQuote: text("source_quote").notNull(),
    difficulty: difficultyEnum("difficulty").default("medium").notNull(),
  },
  (table) => [
    index("questions_quiz_set_id_idx").on(table.quizSetId),
    index("questions_source_document_id_idx").on(table.sourceDocumentId),
  ],
);

export const games = pgTable(
  "games",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    quizSetId: uuid("quiz_set_id")
      .notNull()
      .references(() => quizSets.id, { onDelete: "cascade" }),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roomCode: varchar("room_code", { length: 6 }).notNull(),
    status: gameStatusEnum("status").default("lobby").notNull(),
    settings: jsonb("settings").$type<GameSettings>().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("games_room_code_uidx").on(table.roomCode),
    index("games_quiz_set_id_idx").on(table.quizSetId),
    index("games_host_id_idx").on(table.hostId),
  ],
);

export const gamePlayers = pgTable(
  "game_players",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    nickname: varchar("nickname", { length: 32 }).notNull(),
    finalScore: integer("final_score").default(0).notNull(),
    finalRank: integer("final_rank"),
  },
  (table) => [
    index("game_players_game_id_idx").on(table.gameId),
    index("game_players_user_id_idx").on(table.userId),
  ],
);

export const gameAnswers = pgTable(
  "game_answers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => gamePlayers.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    chosenIndex: integer("chosen_index").notNull(),
    isCorrect: boolean("is_correct").notNull(),
    responseMs: integer("response_ms").notNull(),
    pointsAwarded: integer("points_awarded").default(0).notNull(),
  },
  (table) => [
    index("game_answers_game_id_idx").on(table.gameId),
    index("game_answers_player_id_idx").on(table.playerId),
    index("game_answers_question_id_idx").on(table.questionId),
  ],
);
