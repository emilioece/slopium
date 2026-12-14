export type Member = {
  user_id: number;
  username: string;
  is_host: boolean;
  joined_at: string;
};

export type Score = {
  user_id: number;
  username: string;
  score: number;
};

export type Round = {
  round_number: number;
  question_id: number;
  question: string;
};

export type Lobby = {
  lobby_id: number;
  room_code: string;
  status: string;
};
