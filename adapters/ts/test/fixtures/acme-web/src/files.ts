export function getFile(id: number) {
  return fetch(`/api/files/${id}`);
}

export function dynamicCall(url: string) {
  return fetch(url);
}
