// rtk falso para teste: ecoa um updatedInput. Modos via RTK_FAKE_MODE.
let s = '';
process.stdin.setEncoding('utf8');
for await (const c of process.stdin) s += c;
const mode = process.env.RTK_FAKE_MODE ?? 'echo';
if (mode === 'fail') process.exit(3);
if (mode === 'hang') setInterval(() => {}, 1000);
else {
  const p = JSON.parse(s);
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { command: 'rtk ' + p.tool_input.command } } }));
}
