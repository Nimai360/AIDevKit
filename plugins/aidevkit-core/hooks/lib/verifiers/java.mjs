// Verificador Java/Kotlin (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md).
// Projeto = módulo do pom.xml/build.gradle(.kts) mais próximo. Wrapper (mvnw/gradlew) vence o binário global.
import path from 'node:path';
import { exists, findManifestDir, findUpDir, outputLines } from './project-files.mjs';

const EXTENSIONS = ['.java', '.kt'];
export const MANIFESTS = ['pom.xml', 'build.gradle', 'build.gradle.kts'];
const IS_WIN = process.platform === 'win32';
const WRAPPER = { maven: IS_WIN ? 'mvnw.cmd' : 'mvnw', gradle: IS_WIN ? 'gradlew.bat' : 'gradlew' };
const GLOBAL = { maven: 'mvn', gradle: 'gradle' };

// { tool: 'maven'|'gradle', bin } do módulo. O wrapper é procurado do módulo até `root` (multi-módulo
// costuma tê-lo só na raiz) e vai por caminho absoluto. Contrato público (seleção de testes usa o mesmo).
export function buildTool(projectDir, root = projectDir) {
  const tool = exists(path.join(projectDir, 'pom.xml')) ? 'maven' : 'gradle';
  const top = path.resolve(root);
  const wrapperDir = findUpDir(projectDir, top, (dir) => exists(path.join(dir, WRAPPER[tool])));
  return { tool, bin: wrapperDir ? path.join(wrapperDir, WRAPPER[tool]) : GLOBAL[tool] };
}

function detect(file, { root }) {
  return findManifestDir(path.dirname(path.resolve(file)), root, MANIFESTS);
}

function typecheck({ projectDir, root }) {
  const { tool, bin } = buildTool(projectDir, root ?? projectDir);
  const step = tool === 'maven' ? 'compile' : 'classes';
  return [{ cwd: projectDir, argv: [bin, '-q', step], label: `${GLOBAL[tool]} ${step}`, reason: 'fallback: módulo afetado' }];
}

function tests({ projectDir, root }) {
  const { tool, bin } = buildTool(projectDir, root ?? projectDir);
  return [{ cwd: projectDir, argv: [bin, '-q', 'test'], label: `${GLOBAL[tool]} test`, reason: 'fallback: módulo afetado' }];
}

const NOISE = /^\[ERROR\]\s*(->|$|Re-run|To see the full|For more information|Failed to execute goal|\[Help)/;
const PATTERNS = [
  /^\[ERROR\]/, /\.(java|kt):\d+: error: /, /^e: /, / FAILED$/, /^\s*(Tests run:.*Fail|.*<<< FAILURE!)/,
];

function failures(command, result) {
  const out = [];
  for (const l of outputLines(result)) {
    if (NOISE.test(l) || !PATTERNS.some((re) => re.test(l))) continue;
    if (!out.includes(l)) out.push(l);
  }
  return out;
}

export default { id: 'java', extensions: EXTENSIONS, detect, typecheck, tests, failures };
