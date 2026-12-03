#!/bin/sh
# Bootstrap do DevIAKit (POSIX): checa Node >= 20 e delega ao CLI.
set -eu

usage() { echo "uso: install.sh [--dry-run] [--profile minimal|full] [--skip-deps] [--yes]" >&2; exit 2; }

ARGS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run|--skip-deps|--yes) ARGS="$ARGS $1"; shift ;;
    --profile)
      [ $# -ge 2 ] || usage
      case "$2" in minimal|full) ;; *) usage ;; esac
      ARGS="$ARGS --profile $2"; shift 2 ;;
    *) usage ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js >= 20 não encontrado. Instale o Node LTS (https://nodejs.org) e rode de novo." >&2
  exit 1
fi
NODE_VERSION=$(node -p "process.versions.node")
NODE_MAJOR=${NODE_VERSION%%.*}
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Node $NODE_VERSION encontrado; é necessário >= 20. Atualize o Node LTS (https://nodejs.org)." >&2
  exit 1
fi

DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CLI=${DEVIAKIT_CLI:-"$DIR/cli/bin/deviakit.mjs"}
# shellcheck disable=SC2086
exec node "$CLI" install $ARGS
