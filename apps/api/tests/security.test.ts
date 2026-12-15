import { GuestNicknameSchema, sanitizeNickname } from "@notearena/shared";
import { describe, expect, it } from "vitest";
import { sniffUploadedFile } from "../src/lib/file-sniff.js";

describe("file-type magic-byte sniffing", () => {
  it("accepts valid PDF, DOCX, and TXT payloads", () => {
    expect(
      sniffUploadedFile(Buffer.from("%PDF-1.7\n..."), "notes.pdf"),
    ).toEqual({ ok: true, format: "pdf" });

    expect(
      sniffUploadedFile(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]), "notes.docx"),
    ).toEqual({ ok: true, format: "docx" });

    expect(
      sniffUploadedFile(Buffer.from("Cell biology notes\n"), "notes.txt"),
    ).toEqual({ ok: true, format: "txt" });
  });

  it("rejects spoofed extensions and binary payloads in text files", () => {
    // Windows PE executable renamed to .pdf
    const exeSpoof = sniffUploadedFile(
      Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
      "malware.pdf",
    );
    expect(exeSpoof.ok).toBe(false);

    // Binary NUL byte inside .csv
    const binaryCsv = sniffUploadedFile(
      Buffer.from([0x61, 0x2c, 0x00, 0x62]),
      "bad.csv",
    );
    expect(binaryCsv.ok).toBe(false);
  });
});

describe("nickname sanitization", () => {
  it("strips control chars, zero-width chars, and HTML angle brackets", () => {
    expect(sanitizeNickname("  <script>Alex\u200B\u0007</script>  ")).toBe(
      "scriptAlex/script",
    );
    const parsed = GuestNicknameSchema.parse("  Quiz   Master  ");
    expect(parsed).toBe("Quiz Master");
  });
});
