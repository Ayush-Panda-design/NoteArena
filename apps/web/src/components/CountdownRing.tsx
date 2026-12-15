"use client";

import { useEffect, useState } from "react";

interface CountdownRingProps {
  serverStartTs: number | null;
  durationMs: number;
  clockOffsetMs: number;
}

export function CountdownRing({
  serverStartTs,
  durationMs,
  clockOffsetMs,
}: CountdownRingProps) {
  const [remainingMs, setRemainingMs] = useState(durationMs);

  useEffect(() => {
    if (!serverStartTs || durationMs <= 0) {
      setRemainingMs(0);
      return;
    }

    const update = () => {
      const syncedNow = Date.now() + clockOffsetMs;
      const elapsed = syncedNow - serverStartTs;
      setRemainingMs(Math.max(0, durationMs - elapsed));
    };

    update();
    const interval = setInterval(update, 50);
    return () => clearInterval(interval);
  }, [serverStartTs, durationMs, clockOffsetMs]);

  const progress = durationMs > 0 ? remainingMs / durationMs : 0;
  const seconds = Math.ceil(remainingMs / 1000);
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);
  const urgent = seconds <= 5 && seconds > 0;

  return (
    <div
      className="relative inline-flex items-center justify-center"
      role="timer"
      aria-label={`${seconds} seconds remaining`}
    >
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 88 88">
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          stroke="var(--border)"
          strokeWidth="6"
        />
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          stroke={urgent ? "#f43f5e" : "var(--accent)"}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
        />
      </svg>
      <span
        className={`absolute text-2xl font-bold tabular-nums ${
          urgent ? "text-rose-400" : "text-white"
        }`}
      >
        {seconds}
      </span>
    </div>
  );
}
