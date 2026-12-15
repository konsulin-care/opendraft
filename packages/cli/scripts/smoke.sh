#!/usr/bin/env bash
# Smoke-test the packaged CLI: pack, install into a temp dir, then run
# `opendraft init` and `opendraft validate` against the installed bin.
# Also asserts the packed artifact is self-describing: the bundle advertises
# the current init flags, strict validate flags fail with exit 2, and the
# staged docs (protocol schema plus ADRs) are inside the tarball.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
CLI_DIR="$ROOT/packages/cli"

# The bundle comes from `mise run build-cli` (smoke-cli depends on it).
if [ ! -f "$CLI_DIR/dist/index.js" ]; then
  echo "smoke: $CLI_DIR/dist/index.js is missing; run \`mise run build-cli\` first" >&2
  exit 1
fi

fail() {
  echo "smoke: $1" >&2
  exit 1
}

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

TARBALL="$WORK/opendraft.tgz"
(cd "$CLI_DIR" && pnpm pack --out "$TARBALL" >/dev/null 2>&1 || pnpm pack --pack-destination "$WORK" >/dev/null 2>&1)
if [ ! -f "$TARBALL" ]; then
  TARBALL="$(printf '%s\n' "$WORK"/*.tgz | head -n 1)"
fi

# The tarball must carry the docs staged by the prepack hook.
tar -tzf "$TARBALL" > "$WORK/contents.txt"
grep -q '^package/docs/SCHEMA.md$' "$WORK/contents.txt" \
  || fail "packed tarball is missing package/docs/SCHEMA.md"
grep -qE '^package/docs/ADR/[0-9]{3}-.*\.md$' "$WORK/contents.txt" \
  || fail "packed tarball is missing the ADR markdown"

# Install the tarball in isolation: only the packed files are available.
mkdir -p "$WORK/app"
(cd "$WORK/app" && npm init -y >/dev/null && npm install --no-audit --no-fund "$TARBALL" >/dev/null)

PACKAGE_DIR="$WORK/app/node_modules/@konsulin/opendraft"
[ -f "$PACKAGE_DIR/docs/SCHEMA.md" ] \
  || fail "installed package is missing docs/SCHEMA.md"
compgen -G "$PACKAGE_DIR/docs/ADR/*.md" >/dev/null \
  || fail "installed package is missing the ADR markdown"

export PATH="$WORK/app/node_modules/.bin:$PATH"
cd "$WORK/app"

# The packaged binary must advertise the flags init actually accepts.
INIT_USAGE="$(opendraft init --help)"
printf '%s\n' "$INIT_USAGE" | grep -q -- '--dry-run' \
  || fail "init usage does not advertise --dry-run"
printf '%s\n' "$INIT_USAGE" | grep -q -- '--yes' \
  || fail "init usage does not advertise --yes"

opendraft init demo --manuscript paper
test -f demo/opendraft.yml || { echo "smoke: opendraft.yml was not scaffolded" >&2; exit 1; }
opendraft validate demo

# Strict validate flags: a typo must be a usage error (exit 2), not a pass.
set +e
opendraft validate demo --releases >/dev/null 2>&1
STATUS=$?
set -e
[ "$STATUS" -eq 2 ] || fail "validate --releases exited $STATUS, expected 2"

echo "smoke: OK"
