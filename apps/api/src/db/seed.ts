import { eq } from "drizzle-orm";
import { db, pool } from "./index.js";
import { chunks, documents, questions, quizSets, users } from "./schema.js";

const SEED_USER_ID = "11111111-1111-4111-8111-111111111111";
const SEED_DOC_ID = "22222222-2222-4222-8222-222222222222";
const SEED_QUIZ_SET_ID = "33333333-3333-4333-8333-333333333333";

async function main(): Promise<void> {
  const existingQuiz = await db
    .select({ id: quizSets.id })
    .from(quizSets)
    .where(eq(quizSets.id, SEED_QUIZ_SET_ID));

  if (existingQuiz.length > 0) {
    console.log("Seed data already exists. Skipping.");
    return;
  }

  await db
    .insert(users)
    .values({
      id: SEED_USER_ID,
      email: "host@notearena.local",
      name: "Demo Host",
      avatar: null,
    })
    .onConflictDoNothing();

  await db
    .insert(documents)
    .values({
      id: SEED_DOC_ID,
      ownerId: SEED_USER_ID,
      filename: "Cell_Biology_101.pdf",
      mimeType: "application/pdf",
      status: "ready",
      pageCount: 3,
    })
    .onConflictDoNothing();

  await db.insert(chunks).values([
    {
      documentId: SEED_DOC_ID,
      content:
        "Mitochondria are double-membraned organelles responsible for generating most of the cell's supply of adenosine triphosphate (ATP) through oxidative phosphorylation.",
      pageNumber: 1,
      section: "Organelles",
      chunkIndex: 0,
      metadata: { source: "Cell_Biology_101.pdf" },
    },
    {
      documentId: SEED_DOC_ID,
      content:
        "Ribosomes translate messenger RNA (mRNA) sequences into polypeptide chains during protein synthesis in both prokaryotic and eukaryotic cells.",
      pageNumber: 2,
      section: "Protein Synthesis",
      chunkIndex: 1,
      metadata: { source: "Cell_Biology_101.pdf" },
    },
    {
      documentId: SEED_DOC_ID,
      content:
        "The plasma membrane is a selectively permeable phospholipid bilayer embedded with proteins that regulate transport into and out of the cell.",
      pageNumber: 3,
      section: "Membrane Transport",
      chunkIndex: 2,
      metadata: { source: "Cell_Biology_101.pdf" },
    },
  ]);

  await db.insert(quizSets).values({
    id: SEED_QUIZ_SET_ID,
    ownerId: SEED_USER_ID,
    title: "Cell Biology Basics (Sample)",
    documentIds: [SEED_DOC_ID],
    difficulty: "medium",
  });

  await db.insert(questions).values([
    {
      quizSetId: SEED_QUIZ_SET_ID,
      text: "Which organelle generates most of a eukaryotic cell's ATP via oxidative phosphorylation?",
      options: ["Golgi apparatus", "Mitochondrion", "Lysosome", "Peroxisome"],
      correctIndex: 1,
      explanation:
        "Mitochondria produce the majority of cellular ATP through oxidative phosphorylation across their inner membrane.",
      sourceDocumentId: SEED_DOC_ID,
      sourcePage: 1,
      sourceQuote:
        "Mitochondria are double-membraned organelles responsible for generating most of the cell's supply of adenosine triphosphate (ATP).",
      difficulty: "easy",
    },
    {
      quizSetId: SEED_QUIZ_SET_ID,
      text: "What molecule do ribosomes read to assemble polypeptide chains?",
      options: [
        "Transfer DNA (tDNA)",
        "Messenger RNA (mRNA)",
        "Lipid bilayers",
        "Adenosine diphosphate",
      ],
      correctIndex: 1,
      explanation:
        "Ribosomes translate mRNA codons into amino acid sequences to form polypeptides.",
      sourceDocumentId: SEED_DOC_ID,
      sourcePage: 2,
      sourceQuote:
        "Ribosomes translate messenger RNA (mRNA) sequences into polypeptide chains during protein synthesis.",
      difficulty: "medium",
    },
    {
      quizSetId: SEED_QUIZ_SET_ID,
      text: "What structural feature forms the foundation of the selectively permeable plasma membrane?",
      options: [
        "Cellulose lattice",
        "Peptidoglycan mesh",
        "Phospholipid bilayer",
        "Chitin matrix",
      ],
      correctIndex: 2,
      explanation:
        "The plasma membrane consists of a phospholipid bilayer with embedded transport and signaling proteins.",
      sourceDocumentId: SEED_DOC_ID,
      sourcePage: 3,
      sourceQuote:
        "The plasma membrane is a selectively permeable phospholipid bilayer embedded with proteins.",
      difficulty: "medium",
    },
  ]);

  console.log("Seeded sample quiz set successfully.");
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
