export const SOCKET_EVENTS = {
  // Client -> Server
  ROOM_JOIN: "room:join",
  ROOM_LEAVE: "room:leave",
  LOBBY_KICK: "lobby:kick",
  GAME_START: "game:start",
  ANSWER_SUBMIT: "answer:submit",
  CLOCK_PING: "clock:ping",

  // Server -> Client
  ROOM_STATE: "room:state",
  LOBBY_PLAYER_JOINED: "lobby:player_joined",
  LOBBY_PLAYER_LEFT: "lobby:player_left",
  LOBBY_KICKED: "lobby:kicked",
  LOBBY_COUNTDOWN: "lobby:countdown",
  GAME_START_EVENT: "game:start",
  QUESTION_START: "question:start",
  QUESTION_DISTRIBUTION: "question:distribution",
  ANSWER_ACK: "answer:ack",
  QUESTION_REVEAL: "question:reveal",
  LEADERBOARD_UPDATE: "leaderboard:update",
  GAME_PAUSED: "game:paused",
  GAME_RESUMED: "game:resumed",
  GAME_END: "game:end",
  CLOCK_PONG: "clock:pong",
  ERROR: "error",
} as const;

export type SocketEventName =
  (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
