// Fixture das receitas ast-grep (skill code-navigation). Não é compilada.
export async function loadOrders(url: string) {
  const res = await fetch(url, { method: 'GET' });
  console.log('orders', res.status);
  return res.json();
}

export function plainTotal(items: number[]) {
  return items.reduce((a, b) => a + b, 0);
}

export async function loadCustomer(id: string) {
  const res = await fetch(`/customers/${id}`, { headers: {} });
  return res.json();
}

export function legacy() {
  fetch('/ping');
  axios.get('/orders');
  logger.info('sem console');
}
