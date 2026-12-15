export const SOCKET_EVENTS = {
  // Client -> Server
  ROOM_JOIN: "room:join",
  ROOM_LEAVE: "room:leave",
  GAME_START: "game:start",
  ANSWER_SUBMIT: "answer:submit",

  // Server -> Client
  ROOM_STATE: "room:state",
  PLAYER_JOINED: "player:joined",
  PLAYER_LEFT: "player:left",
  GAME_COUNTDOWN: "game:countdown",
  QUESTION_START: "question:start",
  QUESTION_REVEAL: "question:reveal",
  LEADERBOARD_UPDATE: "leaderboard:update",
  GAME_FINISHED: "game:finished",
  ERROR: "error",
} as const;

export type SocketEventName =
  (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
