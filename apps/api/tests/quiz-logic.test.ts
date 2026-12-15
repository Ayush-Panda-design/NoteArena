import { describe, expect, it } from "vitest";
import {
  deduplicateQuestions,
  isSourceQuoteInChunk,
  selectDiverseChunks,
  validateCandidateQuestion,
} from "../src/lib/quiz-logic.js";
import { checkRateLimit, type RateLimitCounter } from "../src/lib/redis.js";

describe("isSourceQuoteInChunk", () => {
  const chunk =
    "Mitochondria are double-membraned organelles that generate most of the cell's ATP through oxidative phosphorylation.";

  it("matches exact and whitespace/punctuation normalized quotes", () => {
    expect(
      isSourceQuoteInChunk(
        "Mitochondria are double membraned organelles that generate most of the cells ATP",
        chunk,
      ),
    ).toBe(true);
  });

  it("rejects fabricated quotes not present in the chunk", () => {
    expect(
      isSourceQuoteInChunk(
        "Chloroplasts perform photosynthesis in plant leaves using sunlight.",
        chunk,
      ),
    ).toBe(false);
  });
});

describe("validateCandidateQuestion", () => {
  const chunk =
    "Ribosomes translate messenger RNA (mRNA) sequences into polypeptide chains during protein synthesis.";

  it("accepts a valid candidate", () => {
    const res = validateCandidateQuestion(
      {
        question: "What molecule do ribosomes translate into polypeptide chains?",
        options: [
          "Messenger RNA (mRNA)",
          "Transfer DNA",
          "Phospholipid bilayers",
          "Adenosine triphosphate",
        ],
        correct_index: 0,
        explanation: "Ribosomes read mRNA sequences to build polypeptides.",
        source_quote:
          "Ribosomes translate messenger RNA (mRNA) sequences into polypeptide chains",
      },
      chunk,
    );
    expect(res).toEqual({ valid: true });
  });

  it("rejects duplicate options", () => {
    const res = validateCandidateQuestion(
      {
        question: "What molecule do ribosomes translate?",
        options: ["mRNA", "mRNA", "DNA", "ATP"],
        correct_index: 0,
        explanation: "Ribosomes translate mRNA.",
        source_quote: "Ribosomes translate messenger RNA (mRNA) sequences",
      },
      chunk,
    );
    expect(res.valid).toBe(false);
  });

  it("rejects 'All of the above'", () => {
    const res = validateCandidateQuestion(
      {
        question: "What molecule do ribosomes translate?",
        options: ["mRNA", "tRNA", "rRNA", "All of the above"],
        correct_index: 0,
        explanation: "Ribosomes translate mRNA.",
        source_quote: "Ribosomes translate messenger RNA (mRNA) sequences",
      },
      chunk,
    );
    expect(res.valid).toBe(false);
  });
});

describe("selectDiverseChunks", () => {
  it("spreads selection across pages instead of clustering on one page", () => {
    const chunks = [
      { id: "p1-a", documentId: "d1", pageNumber: 1, content: "Page 1 content alpha beta gamma delta.", embedding: [1, 0, 0] },
      { id: "p1-b", documentId: "d1", pageNumber: 1, content: "Page 1 content second chunk here.", embedding: [0.99, 0.1, 0] },
      { id: "p2-a", documentId: "d1", pageNumber: 2, content: "Page 2 content alpha beta gamma delta.", embedding: [0, 1, 0] },
      { id: "p3-a", documentId: "d1", pageNumber: 3, content: "Page 3 content alpha beta gamma delta.", embedding: [0, 0, 1] },
    ];

    const selected = selectDiverseChunks(chunks, 3);
    const pages = new Set(selected.map((c) => c.pageNumber));
    expect(pages.size).toBe(3);
  });
});

describe("deduplicateQuestions", () => {
  it("drops near-identical questions based on embedding cosine similarity", () => {
    const items = [
      { text: "What generates ATP?", embedding: [1, 0, 0] },
      { text: "Which organelle makes ATP?", embedding: [0.99, 0.05, 0] },
      { text: "What do ribosomes translate?", embedding: [0, 1, 0] },
    ];

    const deduped = deduplicateQuestions(items, 0.88);
    expect(deduped.map((q) => q.text)).toEqual([
      "What generates ATP?",
      "What do ribosomes translate?",
    ]);
  });
});

describe("checkRateLimit", () => {
  it("enforces max requests per window", async () => {
    const counts = new Map<string, number>();
    const mockCounter: RateLimitCounter = {
      async incr(key) {
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return next;
      },
      async expire() {
        return 1;
      },
    };

    const r1 = await checkRateLimit(mockCounter, "user-1", 2, 60);
    const r2 = await checkRateLimit(mockCounter, "user-1", 2, 60);
    const r3 = await checkRateLimit(mockCounter, "user-1", 2, 60);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
  });
});
