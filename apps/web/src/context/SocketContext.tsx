"use client";

import { SOCKET_EVENTS, type SocketEventName } from "@notearena/shared";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { io, type Socket } from "socket.io-client";

export type ConnectionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";

interface SocketContextValue {
  status: ConnectionStatus;
  clockOffsetMs: number;
  lastError: string | null;
  connectSocket: (nickname?: string) => Socket;
  disconnectSocket: () => void;
  emitEvent: (event: SocketEventName, payload?: unknown) => void;
  subscribe: <T>(
    event: SocketEventName | string,
    handler: (payload: T) => void,
  ) => () => void;
}

const SocketContext = createContext<SocketContextValue | null>(null);

const SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4000";

export function SocketProvider({ children }: { children: ReactNode }) {
  const socketRef = useRef<Socket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);

  const disconnectSocket = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setStatus("disconnected");
  }, []);

  const connectSocket = useCallback((nickname?: string): Socket => {
    if (socketRef.current && socketRef.current.connected) {
      return socketRef.current;
    }
    if (socketRef.current) {
      socketRef.current.disconnect();
    }

    setStatus("connecting");
    setLastError(null);

    const socket = io(SOCKET_URL, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 800,
      auth: nickname ? { nickname } : {},
    });

    socket.on("connect", () => {
      setStatus("connected");
      setLastError(null);
      socket.emit(SOCKET_EVENTS.CLOCK_PING, { clientTs: Date.now() });
    });

    socket.on(
      SOCKET_EVENTS.CLOCK_PONG,
      (payload: { clientTs: number; serverTs: number }) => {
        const rtt = Date.now() - payload.clientTs;
        const estimatedServerNow = payload.serverTs + rtt / 2;
        setClockOffsetMs(estimatedServerNow - Date.now());
      },
    );

    socket.on("disconnect", () => {
      setStatus("reconnecting");
    });

    socket.io.on("reconnect_attempt", () => {
      setStatus("reconnecting");
    });

    socket.io.on("reconnect", () => {
      setStatus("connected");
      socket.emit(SOCKET_EVENTS.CLOCK_PING, { clientTs: Date.now() });
    });

    socket.on("connect_error", (err: Error) => {
      setLastError(err.message);
      setStatus("disconnected");
    });

    socketRef.current = socket;
    return socket;
  }, []);

  const emitEvent = useCallback((event: SocketEventName, payload?: unknown) => {
    socketRef.current?.emit(event, payload);
  }, []);

  const subscribe = useCallback(
    <T,>(event: SocketEventName | string, handler: (payload: T) => void) => {
      const socket = socketRef.current;
      if (!socket) {
        return () => undefined;
      }
      const wrapped = (data: T) => handler(data);
      socket.on(event, wrapped);
      return () => {
        socket.off(event, wrapped);
      };
    },
    [],
  );

  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
    };
  }, []);

  const value = useMemo<SocketContextValue>(
    () => ({
      status,
      clockOffsetMs,
      lastError,
      connectSocket,
      disconnectSocket,
      emitEvent,
      subscribe,
    }),
    [
      status,
      clockOffsetMs,
      lastError,
      connectSocket,
      disconnectSocket,
      emitEvent,
      subscribe,
    ],
  );

  return (
    <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
  );
}

export function useNoteArenaSocket(): SocketContextValue {
  const ctx = useContext(SocketContext);
  if (!ctx) {
    throw new Error("useNoteArenaSocket must be used inside SocketProvider");
  }
  return ctx;
}
