import type { CombatSnapshot } from "../../shared/combat/model";
import type { FightRecord } from "../db/schema";

export function currentQuestion(state: CombatSnapshot, fight: FightRecord) {
  return state.quizDraw?.active ?? fight.questions[state.currentQuestionIndex];
}
