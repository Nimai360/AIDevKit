import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export const PRIVATE = [
  [/C:[\/]+Users/i, "caminho de usuário Windows"],
  [/\/home\/[^\s/]+/, "caminho /home/<x>"],
  [/\/Users\/[^\s/]+/, "caminho /Users/<x>"],
  // TLD alfabético evita falso positivo em pacote npm versionado (@escopo/pkg@1.2.3)
  [/[\w.+-]+@[\w-]+(\.[\w-]+)*\.[A-Za-z]{2,}\b/, "e-mail"],
  [/~\/\.claude\/skills\//, "referência a ~/.claude/skills/"],
  [/Ap[êe]ndice [CD]\b/, "apêndices de engajamento real removidos"],
];

// Denylist local opcional (fora do repo): um termo por linha.
export function loadDenylist() {
  try {
    return readFileSync(join(homedir(), ".claude", "aidevkit", "denylist.txt"), "utf8")
      .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  } catch {
    return [];
  }
}
