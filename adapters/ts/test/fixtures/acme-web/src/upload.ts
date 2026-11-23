import axios from 'axios';

const BASE = import.meta.env?.API ?? '';

export async function uploadAll(paths: string[]) {
  for (const p of paths) await axios.post(`${BASE}/api/receive`, { path: p });
}
