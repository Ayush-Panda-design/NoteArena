import type { Server as SocketIOServer } from "socket.io";
import { getRedis } from "../lib/redis.js";
import { GameEngine } from "./engine.js";
import { RedisRoomStore } from "./store.js";

let engineInstance: GameEngine | null = null;

export function initGameEngine(io: SocketIOServer): GameEngine {
  const store = new RedisRoomStore(getRedis());
  engineInstance = new GameEngine(io, store);
  return engineInstance;
}

export function getGameEngine(): GameEngine {
  if (!engineInstance) {
    throw new Error("GameEngine has not been initialized");
  }
  return engineInstance;
}
