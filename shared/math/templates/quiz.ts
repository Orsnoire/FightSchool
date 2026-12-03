import type { Question } from "../../schema";
import { deterministicShuffle } from "../../shuffle";
import { PASCAL_IDS, pascalVariants, type PascalId } from "./pascal";
import { FACTORING_TEMPLATES, factoringVariants, type FactoringId, type Variant } from "./factoring";

export const QUIZ_TEMPLATE_IDS = [...PASCAL_IDS, ...FACTORING_TEMPLATES.map(item => item.id)] as const;
export type QuizTemplateId = typeof QUIZ_TEMPLATE_IDS[number];
export function isQuizTemplateId(id: string): id is QuizTemplateId {
  return QUIZ_TEMPLATE_IDS.some(known => known === id);
}

const pools = new Map<FactoringId, readonly Variant[]>();
export function quizVariants(id: QuizTemplateId): readonly Variant[] {
  if (PASCAL_IDS.some(known => known === id)) return pascalVariants(id as PascalId);
  const factoring = id as FactoringId;
  if (!pools.has(factoring)) pools.set(factoring, factoringVariants(factoring));
  return pools.get(factoring)!;
}

export interface SelectedTemplate { id: QuizTemplateId; timeLimit: number }
export function selectedTemplates(questions: Question[]): SelectedTemplate[] {
  const selected = new Map<QuizTemplateId, SelectedTemplate>();
  for (const q of questions) {
    if (q.quizTemplate && !selected.has(q.quizTemplate)) selected.set(q.quizTemplate, { id: q.quizTemplate, timeLimit: q.timeLimit });
  }
  return [...selected.values()];
}

/** Each persisted slot is a playable example and contributes one timer to the target. */
export function planQuiz(fixed: Question[], templates: SelectedTemplate[], targetRounds: number): Question[] {
  if (!templates.length) return fixed;
  const count = Math.max(templates.length, targetRounds - fixed.length);
  const slots = Array.from({ length: count }, (_, index) => {
    const template = templates[index % templates.length];
    const occurrence = Math.floor(index / templates.length);
    const pool = quizVariants(template.id);
    return { ...pool[occurrence % pool.length], id: `quiz:${template.id}:${occurrence + 1}`,
      quizTemplate: template.id, timeLimit: template.timeLimit };
  });
  return [...fixed, ...slots];
}

export interface QuizDrawState {
  salt: string;
  families: Partial<Record<QuizTemplateId, { remaining: number[]; cycle: number; last?: number }>>;
  active?: Question;
}

/** Called once at round selection. Feedback, refresh and reconnect read the stored active question. */
export function drawQuizRound(state: QuizDrawState, slot: Question): Question {
  const id = slot.quizTemplate;
  if (!id) {
    delete state.active;
    return slot;
  }
  const pool = quizVariants(id);
  const deck = state.families[id] ??= { remaining: [], cycle: 0 };
  if (!deck.remaining.length) {
    deck.remaining = deterministicShuffle(pool.map((_, i) => i), state.salt + ":" + id + ":" + deck.cycle++);
    const end = deck.remaining.length - 1;
    if (end > 0 && deck.remaining[end] === deck.last) {
      [deck.remaining[0], deck.remaining[end]] = [deck.remaining[end], deck.remaining[0]];
    }
  }
  deck.last = deck.remaining.pop()!;
  state.active = { ...pool[deck.last], id: slot.id, quizTemplate: id, timeLimit: slot.timeLimit };
  return state.active;
}
