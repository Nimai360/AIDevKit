// Runner falso: table["cmd arg1 arg2"] = Result | (args) => Result. Ausente => notFound.
export function fakeRunner(table = {}) {
  const calls = [];
  const callOpts = [];
  return {
    calls,
    callOpts,
    async run(cmd, args = [], opts = {}) {
      const key = [cmd, ...args].join(' ');
      calls.push(key);
      callOpts.push(opts);
      const entry = table[key] ?? table[cmd];
      if (entry === undefined) return { code: null, stdout: '', stderr: '', notFound: true };
      const r = typeof entry === 'function' ? entry(args, opts) : entry;
      return { code: 0, stdout: '', stderr: '', notFound: false, ...r };
    },
  };
}
