import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export const PRIVATE = [
  [/C:[\/]+Users/i, "caminho de usuário Windows"],
  [/\/home\/[^\s/]+/, "caminho /home/<x>"],
  [/\/Users\/[^\s/]+/, "caminho /Users/<x>"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/, "e-mail"],
  [/~\/\.claude\/skills\//, "referência a ~/.claude/skills/"],
  [/Ap[êe]ndice [CD]\b/, "apêndices de engajamento real removidos"],
];

// Denylist local opcional (fora do repo): um termo por linha.
export function loadDenylist() {
  try {
    return readFileSync(join(homedir(), ".claude", "deviakit", "denylist.txt"), "utf8")
      .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  } catch {
    return [];
  }
}
