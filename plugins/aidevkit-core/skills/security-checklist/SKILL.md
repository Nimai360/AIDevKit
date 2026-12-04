---
name: security-checklist
description: Use ao revisar ou planejar código com superfície de ataque (endpoint, formulário, upload, autenticação, integração externa) para checar os controles de segurança que costumam faltar. Complementa security-audit, que é a auditoria completa.
---

# Checklist de segurança

Quando for relevante para a mudança, verifique:

- Validação e sanitização no servidor; autenticação e autorização.
- IDOR: o recurso pertence a quem pede? Confira a posse em todo acesso por id.
- Mass-assignment: o corpo da requisição não escolhe campos protegidos (papel, dono, preço).
- CSRF quando o credencial é enviado automaticamente (cookie).
- XSS: codificação de saída no contexto certo (HTML, atributo, JS, URL).
- SSRF: URL vinda do usuário passa por allowlist; sem acesso a rede interna ou metadata.
- Upload seguro: tipo e tamanho validados, nome regenerado, fora do diretório servido.
- Sessão: cookie `HttpOnly`/`Secure`/`SameSite`, expiração e invalidação no logout.
- JWT: algoritmo fixado, expiração curta, validação de `aud`/`iss`, sem segredo no cliente.
- Rate limit em endpoint crítico (login, reset de senha, envio de mensagem, pagamento).
- Headers de segurança e CSP.
- Scan de dependências; gestão e rotação de segredos (nunca em código ou commit).

## Regra de fronteira

Nunca trate validação do frontend como fronteira de segurança: ela é conveniência de UX.
Toda regra precisa existir também no servidor.

## Quando usar outra skill

Auditoria completa ou pentest: `security-audit`. Revisão só do diff pendente: `security-review`.
