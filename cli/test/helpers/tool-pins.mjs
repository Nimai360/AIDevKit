import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Versões que o runner falso reporta = pins do manifest. Fonte única: pin novo no manifest não quebra
// os testes de install/doctor (antes cada teste tinha a sua cópia e ficava para trás).
const manifest = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../deviakit.manifest.json', import.meta.url)), 'utf8'));

// Ferramentas obrigatórias no pin; `include` acrescenta opcionais pelo nome.
export function toolPins({ include = [] } = {}) {
  return Object.fromEntries(
    manifest.tools
      .filter((t) => t.pin && (!t.optional || include.includes(t.name)))
      .map((t) => [t.name, t.pin]),
  );
}
