import assert from "node:assert/strict";
import { test } from "node:test";
import { FACTORING_TEMPLATES } from "../../shared/math/templates/factoring";
import { quizVariants, planQuiz } from "../../shared/math/templates/quiz";
import { questionsFromCsvRows } from "../../client/src/features/fight-authoring/csv";
import { currentQuestion } from "../../worker/combat/current-question";
import { createCombatRoom } from "../../worker/combat/room-state";
import { snapshotMessage } from "../../worker/combat/room-messages";
import { applyStudentCommand } from "../../worker/combat/commands";
import { advancePhase, startQuestion, addStudent } from "../../worker/combat/engine";
import { questionKey, masteryQuestionKey } from "../../worker/progression/question-key";
import { fight, student } from "./fixtures";

test("every factoring skill has distinct prompts, four distinct choices and one keyed option", () => {
  for (const skill of FACTORING_TEMPLATES) {
    const variants = quizVariants(skill.id);
    assert.ok(variants.length >= 24);
    assert.equal(new Set(variants.map(q => q.question)).size, variants.length);
    for (const q of variants) {
      assert.equal(new Set(q.options).size, 4);
      assert.equal(q.options!.filter(a => a === q.correctAnswer).length, 1);
    }
  }
});

test("a one-slot fight exhausts its skill pool across rounds and reconnects, and retries retain prior evidence", () => {
  const skill = FACTORING_TEMPLATES.find(t => t.id === "factor-quartic-v1")!;
  const source = { ...fight, questions: planQuiz([], [skill], 1) };
  const room = createCombatRoom(source, "complex");
  const learner = student();
  room.snapshot = startQuestion(addStudent(room.snapshot, learner));
  const count = quizVariants(skill.id).length;
  const seen = new Set<string>();
  let last = "";
  for (let i = 0; i <= count; i++) {
    const q = currentQuestion(room.snapshot, room.fight);
    if (i < count) assert.ok(!seen.has(q.question));
    assert.notEqual(q.question, last);
    last = q.question;
    seen.add(last);
    const wire = snapshotMessage(room).question!;
    assert.equal(wire.question, q.question);
    assert.equal(wire.correctAnswer, undefined);
    assert.deepEqual(snapshotMessage(JSON.parse(JSON.stringify(room))).question, wire);
    assert.equal(masteryQuestionKey(q), masteryQuestionKey(source.questions[0]));
    room.snapshot = applyStudentCommand(room.snapshot, room.fight, learner.id, {
      type: "answer", commandId: "test-answer", answer: q.correctAnswer, questionId: wire.id, round: room.snapshot.round,
    }, Number.MAX_SAFE_INTEGER);
    assert.ok(room.snapshot.players[learner.id].lastAnswerCorrect);
    assert.equal(room.snapshot.pendingAttempts!.at(-1)!.questionVersion, questionKey(q));
    room.snapshot = advancePhase(room.snapshot, room.fight);
    assert.equal(snapshotMessage(room).question!.correctAnswer, q.correctAnswer);
    room.snapshot.currentPhase = "enemy_ai";
    room.snapshot = advancePhase(room.snapshot, room.fight);
    for (const attempt of room.snapshot.pendingAttempts!) {
      assert.equal(questionKey(room.snapshot.pendingQuizQuestions![attempt.questionVersion]), attempt.questionVersion);
    }
  }
  assert.equal(seen.size, count);
});

test("CSV skills are optional and a resumed pre-feature room uses its saved question", () => {
  const base = {"question text":"A prompt", "question type":"multiple_choice", answer1:"A", answer2:"B"};
  const [fixed, skill, unknown] = questionsFromCsvRows([base, {...base,"Quiz Template":"factor-review-v1"}, {...base,"Quiz Template":"future-id"}]);
  assert.equal(fixed.quizTemplate, undefined);
  assert.equal(skill.quizTemplate, "factor-review-v1");
  assert.equal(unknown.quizTemplate, undefined);
  const room = createCombatRoom({...fight, questions:[fixed, skill]}, "mixed");
  assert.deepEqual(currentQuestion(room.snapshot, room.fight), fixed);
  delete room.snapshot.quizDraw;
  room.snapshot.currentQuestionIndex = 1;
  assert.deepEqual(currentQuestion(room.snapshot, room.fight), skill);
});
