import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SocketProvider } from "@/context/SocketContext";
import "./globals.css";

export const metadata: Metadata = {
  title: "NoteArena — Live Multiplayer Study Quizzes",
  description:
    "Upload your study notes, generate AI-cited MCQs, and compete live with friends.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased">
        <SocketProvider>{children}</SocketProvider>
      </body>
    </html>
  );
}
