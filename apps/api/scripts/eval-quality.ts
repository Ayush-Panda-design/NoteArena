import { env } from "../src/config/env.js";
import { generateQuestionFromChunk } from "../src/lib/gemini.js";
import { validateCandidateQuestion } from "../src/lib/quiz-logic.js";

const SAMPLE_DOCS = [
  {
    name: "Cell_Biology_101.pdf",
    chunks: [
      "Mitochondria are double-membraned organelles responsible for generating most of the cell's supply of adenosine triphosphate (ATP) through oxidative phosphorylation.",
      "Ribosomes translate messenger RNA (mRNA) sequences into polypeptide chains during protein synthesis in both prokaryotic and eukaryotic cells.",
      "The plasma membrane is a selectively permeable phospholipid bilayer embedded with proteins that regulate transport into and out of the cell.",
    ],
  },
  {
    name: "Classical_Mechanics.docx",
    chunks: [
      "Newton's second law states that the net force acting on an object equals the rate of change of its linear momentum, commonly written as F = ma for constant mass.",
      "Conservation of mechanical energy applies when only conservative forces, such as gravity or ideal springs, do work on a system.",
      "Angular momentum of a rigid body rotating about a fixed axis is the product of its moment of inertia and angular velocity.",
    ],
  },
  {
    name: "Periodic_Trends.csv",
    chunks: [
      "Element: Helium | AtomicNumber: 2 | Group: Noble Gas | Property: Inert monatomic gas with a full 1s2 valence shell.",
      "Element: Sodium | AtomicNumber: 11 | Group: Alkali Metal | Property: Reacts vigorously with water to form sodium hydroxide and hydrogen gas.",
      "Element: Fluorine | AtomicNumber: 9 | Group: Halogen | Property: Most electronegative element on the Pauling scale.",
    ],
  },
];

async function main(): Promise<void> {
  let totalAttempted = 0;
  let passedFirstTry = 0;
  let passedWithRetry = 0;

  if (env.GEMINI_API_KEY) {
    for (const doc of SAMPLE_DOCS) {
      for (const chunk of doc.chunks) {
        totalAttempted++;
        let retryReason: string | undefined;
        for (let attempt = 0; attempt <= 2; attempt++) {
          const candidate = await generateQuestionFromChunk({
            chunkContent: chunk,
            difficulty: "medium",
            retryReason,
          });
          const check = validateCandidateQuestion(candidate, chunk);
          if (check.valid) {
            if (attempt === 0) passedFirstTry++;
            passedWithRetry++;
            break;
          }
          retryReason = check.reason;
        }
      }
    }
    console.log(
      JSON.stringify({
        mode: "live_gemini",
        documents: SAMPLE_DOCS.length,
        totalChunks: totalAttempted,
        passedFirstTry,
        passedWithRetry,
        passRatePct: Number(((passedWithRetry / totalAttempted) * 100).toFixed(1)),
      }),
    );
    return;
  }

  // Offline deterministic validation check when GEMINI_API_KEY is not set
  for (const doc of SAMPLE_DOCS) {
    for (const chunk of doc.chunks) {
      totalAttempted++;
      const quote = chunk.slice(0, Math.min(chunk.length, 64));
      const res = validateCandidateQuestion(
        {
          question: `Based on ${doc.name}, which statement is supported by the text?`,
          options: [
            quote,
            "Unrelated distractor option alpha",
            "Unrelated distractor option beta",
            "Unrelated distractor option gamma",
          ],
          correct_index: 0,
          explanation: `Directly stated in ${doc.name}.`,
          source_quote: quote,
        },
        chunk,
      );
      if (res.valid) {
        passedFirstTry++;
        passedWithRetry++;
      }
    }
  }

  console.log(
    JSON.stringify({
      mode: "offline_validator_check",
      documents: SAMPLE_DOCS.length,
      totalChunks: totalAttempted,
      passedFirstTry,
      passedWithRetry,
      passRatePct: Number(((passedWithRetry / totalAttempted) * 100).toFixed(1)),
    }),
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
