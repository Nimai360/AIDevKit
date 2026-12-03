export async function sendReceive(path: string) {
  return fetch('/api/receive', { method: 'POST', body: JSON.stringify({ path }) });
}
