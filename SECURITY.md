# Security Policy

## What this kit does

AIDevKit installs hooks, MCP servers, plugins and settings into your Claude Code configuration, and its installer and CLI run **locally with your permissions**. Review `aidevkit.manifest.json`, `plugins/` and `docs/components/hooks.md` before installing.

## Supported versions

| Version | Supported |
|---|---|
| 2.0.x | yes |
| < 2.0 | no |

## Reporting a vulnerability

Use GitHub private vulnerability reporting: on the repository, go to **Security -> Report a vulnerability**. Do not open a public issue for security problems.

## Scope

In scope: the installer and uninstaller, backup/restore, hooks, MCP server configuration, the CLI, and anything that could leak secrets or execute unintended code.

Out of scope: vulnerabilities in third-party tools the kit installs (Claude Code, Serena, graphify, etc.; report those upstream), and issues requiring a machine that is already compromised.
