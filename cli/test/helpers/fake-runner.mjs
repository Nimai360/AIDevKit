// Runner falso: table["cmd arg1 arg2"] = Result | (args) => Result. Ausente => notFound.
export function fakeRunner(table = {}) {
  const calls = [];
  return {
    calls,
    async run(cmd, args = []) {
      const key = [cmd, ...args].join(' ');
      calls.push(key);
      const entry = table[key] ?? table[cmd];
      if (entry === undefined) {
        return { code: null, stdout: '', stderr: '', notFound: true };
      }
      const r = typeof entry === 'function' ? entry(args) : entry;
      return { code: 0, stdout: '', stderr: '', notFound: false, ...r };
    },
  };
}
