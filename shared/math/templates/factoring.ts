import type { Question } from "../../schema";
import { deterministicShuffle } from "../../shuffle";

export const FACTORING_TEMPLATES = [
  { id: "factor-review-v1", title: "Choose a factoring strategy", timeLimit: 60,
    description: "Identify a first move and its factorization over the integers.", keywords: "GCF grouping trinomial patterns difference squares review" },
  { id: "factor-conjugates-v1", title: "Factor a sum of squares", timeLimit: 45,
    description: "Write a quadratic binomial as a product of conjugate linear factors.", keywords: "imaginary conjugate scaled binomial" },
  { id: "factor-radicals-v1", title: "Factor with imaginary radicals", timeLimit: 75,
    description: "Write exact complex linear factors when the constant is not a square.", keywords: "radical square root" },
  { id: "factor-gcf-complex-v1", title: "Remove a GCF and factor over the complex numbers", timeLimit: 75,
    description: "Keep the common monomial and split the remaining sum of squares.", keywords: "GCF monomial cubic" },
  { id: "factor-quartic-v1", title: "Finish factoring a fourth-degree binomial", timeLimit: 90,
    description: "Use a difference of squares and split the remaining quadratic over the complex numbers.", keywords: "quartic complete difference squares" },
  { id: "factor-domain-v1", title: "Decide when a factorization is complete", timeLimit: 60,
    description: "Compare the real and complex stopping points for a quadratic factor.", keywords: "domain irreducible real complex" },
  { id: "factor-verify-v1", title: "Verify conjugate factors", timeLimit: 45,
    description: "Multiply proposed complex factors and identify the polynomial they recover.", keywords: "multiply verify errors conjugates" },
] as const;

export type FactoringId = typeof FACTORING_TEMPLATES[number]["id"];
export type Variant = Pick<Question, "question" | "type" | "options" | "correctAnswer">;
const math = (s: string) => "\\(" + s + "\\)";
const coeff = (n: number) => n === 1 ? "" : String(n);
const pair = (term: string, offset: string) => "(" + term + "-" + offset + ")(" + term + "+" + offset + ")";

function choose(question: string, answers: string[]): Variant {
  return { question, type: "multiple_choice", options: deterministicShuffle(answers, question), correctAnswer: answers[0] };
}
function algebra(question: string, answers: string[]) {
  return choose(question, answers.map(math));
}

export function factoringVariants(id: FactoringId): Variant[] {
  const variants: Variant[] = [];
  for (const x of ["x", "t", "y"]) {
    for (let b = 2; b <= 9; b++) {
      const square = b*b, linear = x + "^2", bi = b + "i";
      const product = pair(x, bi);
      const real = pair(x, String(b));
      const quadratic = linear + "+" + square;
      const factorOverC = (p: string) => "Factor " + math(p) + " completely over the complex numbers.";
      if (id === "factor-review-v1") {
        const tasks = [
          [b + x + "^2+" + (b*(b+1)) + x, "GCF", b + x + "(" + x + "+" + (b+1) + ")"],
          [linear + "-" + square, "Difference of squares", real],
          [linear + "+" + (2*b+1) + x + "+" + b*(b+1), "Trinomial", "(" + x + "+" + b + ")(" + x + "+" + (b+1) + ")"],
          [x + "^3+" + b + x + "^2+" + (b+1) + x + "+" + b*(b+1), "Grouping", "(" + x + "+" + b + ")(" + x + "^2+" + (b+1) + ")"],
        ];
        for (const [p, strategy, answer] of tasks) {
          const options = [strategy + " — " + math(answer), ...tasks.filter(t => t[1] !== strategy).map(t => t[1] + " — " + math(t[2]))];
          variants.push(choose("Which strategy and factorization work over the integers for " + math(p) + "?", options));
        }
      }
      if (id === "factor-conjugates-v1" || id === "factor-verify-v1") {
        for (let a = 1; a <= 5; a++) {
          if ([2,3,5].some(p => a % p === 0 && b % p === 0)) continue;
          const ax = coeff(a) + x, leading = coeff(a*a) + linear;
          const p = leading + "+" + square, conjugates = pair(ax, bi);
          variants.push(id === "factor-conjugates-v1"
            ? algebra(factorOverC(p), [conjugates, pair(ax, String(b)), "(" + ax + "+" + bi + ")^2", pair(ax, square + "i")])
            : algebra("Multiply " + math(conjugates) + ". Which polynomial do the factors verify?",
              [p, leading + "-" + square, leading + "+" + (2*a*b) + "i" + x + "-" + square, leading + "+" + b]));
        }
      }
      if (id === "factor-radicals-v1") {
        for (const m of [2,3,5,7]) {
          const offset = b + "i\\sqrt{" + m + "}";
          variants.push(algebra(factorOverC(linear + "+" + square*m), [pair(x, offset), pair(x, b + "\\sqrt{" + m + "}"), pair(x, (b*m) + "i"), "(" + x + "+" + offset + ")^2"]));
        }
      }
      if (id === "factor-gcf-complex-v1") {
        for (const g of [2,3,4,5,6]) {
          variants.push(algebra(factorOverC(g + x + "^3+" + g*square + x), [g + x + product, g + product, g + x + real, x + product]));
        }
      }
      if (id === "factor-quartic-v1") {
        variants.push(algebra(factorOverC(x + "^4-" + square*square), [real + product, real + "(" + quadratic + ")", "(" + x + "-" + b + ")^2(" + x + "+" + bi + ")^2", "(" + linear + "-" + square + ")^2"]));
      }
      if (id === "factor-domain-v1") {
        for (const g of [2,3,5]) {
          const outside = "(" + x + "-" + g + ")";
          variants.push(choose("Consider " + math(outside + "(" + quadratic + ")") + ". Which statement gives the correct stopping point?",
            ["Complete over the reals. Over the complex numbers the product is " + math(outside + product) + ".",
             "Complete over both the real and complex numbers.",
             "Over the reals the quadratic factors as " + math(real) + ".",
             "Over the complex numbers the quadratic factors as " + math("(" + x + "+" + bi + ")^2") + "."]));
        }
      }
    }
  }
  return variants;
}
