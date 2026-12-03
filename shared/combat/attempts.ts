import type { CombatPlayer, CombatSnapshot } from "./model";
import type { FightQuestion } from "../../worker/db/schema";
import { questionKey } from "../../worker/progression/question-key";

/** Server-only outbox. Question content is read from the room's frozen fight on flush,
 * so a classroom timeout does not checkpoint the same rich HTML once per student. */
export interface QuestionAttempt {
  round: number;
  studentId: string;
  guildId: string | null;
  job: CombatPlayer["characterClass"];
  questionId: string;
  questionVersion: string;
  outcome: "correct" | "incorrect" | "unanswered";
}
export function recordAttempt(
  state: CombatSnapshot,
  player: CombatPlayer,
  question: FightQuestion,
  submitted: boolean,
) {
  const attempts = (state.pendingAttempts ||= []);
  if (
    attempts.some(
      (a) => a.round === state.round && a.studentId === player.studentId,
    )
  )
    return;
  const version = questionKey(question);
  if (state.quizDraw?.active) (state.pendingQuizQuestions ??= {})[version] = question;
  attempts.push({
    round: state.round,
    studentId: player.studentId,
    guildId: player.questGuildId || null,
    job: player.characterClass,
    questionId: question.id,
    questionVersion: version,
    outcome: !submitted
      ? "unanswered"
      : player.lastAnswerCorrect
        ? "correct"
        : "incorrect",
  });
}
