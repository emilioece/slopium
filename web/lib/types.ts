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

export type RoundGuess = {
  user_id: number;
  username: string;
  guess_text: string;
  score: number;
  is_subject: boolean;
};

export type Round = {
  round_number: number;
  question_id: number;
  question: string;
  target_user_id: number;
  target_username: string;
  you_are_target: boolean;
  awaiting_target: boolean;
  round_started_at: string;
  answer_seconds: number;
  guess_seconds: number;
  round_seconds: number;
  correct_answer?: string | null;
  revealed?: boolean;
  you_have_guessed?: boolean;
  guesses_in?: number;
  guesses_needed?: number;
  round_guesses?: RoundGuess[];
};

export type Lobby = {
  lobby_id: number;
  room_code: string;
  status: string;
  current_round?: number | null;
  round_seconds?: number;
  max_rounds?: number;
  host_user_id?: number | null;
};
