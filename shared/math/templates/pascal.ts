import type { Question } from "../../schema";

export const PASCAL_IDS = ["pascal-row-v1", "binomial-coefficient-v1", "scaled-binomial-v1"] as const;
export type PascalId = typeof PASCAL_IDS[number];

export const PASCAL_TEMPLATES = [
  { id: "pascal-row-v1", title: "Pascal’s triangle entries", timeLimit: 30,
    description: "Read a specified entry from a numbered row of the triangle.", keywords: "row position entry" },
  { id: "binomial-coefficient-v1", title: "Term coefficient in (x + y)ⁿ", timeLimit: 45,
    description: "Find the coefficient of a specified term in a power of x + y.", keywords: "unscaled unit coefficients expansion" },
  { id: "scaled-binomial-v1", title: "Term coefficient in (ax + by)ⁿ", timeLimit: 60,
    description: "Find a term’s coefficient when one or both terms have numerical factors.", keywords: "scaled signed numerical factors expansion" },
] as const;

type Variant = Pick<Question, "question" | "type" | "options" | "correctAnswer">;
const inline = (latex: string) => `\\(${latex}\\)`;
const power = (variable: string, n: number) => n === 0 ? "" : n === 1 ? variable : `${variable}^{${n}}`;

const factor = (coefficient: number, variable: string) =>
  (Math.abs(coefficient) === 1 ? "" : String(Math.abs(coefficient))) + variable;

function buildPool(id: PascalId): Variant[] {
  const variants: Variant[] = [];
  let row = [1];
  function add(prompt: string, answer: number) {
    variants.push({ question: prompt + " Enter an integer.", type: "short_answer", correctAnswer: String(answer) });
  }
  for (let n = 1; n <= 8; n++) {
    row = [...row, 0].map((value, i) => value + (row[i - 1] || 0));
    for (let k = 1; k < n; k++) {
      if (id === "pascal-row-v1") {
        add(`In row ${n} of Pascal’s triangle, what is entry ${k + 1} from the left? The top is row 0 and the leftmost entry is entry 1.`, row[k]);
        continue;
      }
      const term = inline(power("x", n - k) + power("y", k));
      const prompt = (base: string) => `What is the coefficient of ${term} in the expansion of ${inline(`(${base})^{${n}}`)}?`;
      if (id === "binomial-coefficient-v1") {
        add(prompt("x+y"), row[k]);
      } else if (n <= 5) {
        for (const a of [1, 2, 3]) for (const b of [-3, -2, -1, 1, 2, 3]) {
          if (a === 1 && Math.abs(b) === 1) continue;
          const base = factor(a, "x") + (b < 0 ? "-" : "+") + factor(b, "y");
          add(prompt(base), row[k] * a ** (n - k) * b ** k);
        }
      }
    }
  }
  return variants;
}

const pools = new Map<PascalId, Variant[]>();
export function pascalVariants(id: PascalId): readonly Variant[] {
  if (!pools.has(id)) pools.set(id, buildPool(id));
  return pools.get(id)!;
}
