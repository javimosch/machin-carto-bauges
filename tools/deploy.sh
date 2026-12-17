#!/bin/sh
# Ship web/ to a server you own: a static file server pointed at $DEPLOY_PATH/web (nginx, caddy, anything).
# Config in env or in an untracked .deployrc next to the repo root:
#   DEPLOY_HOST=myserver          # ssh host
#   DEPLOY_PATH=/srv/carto        # remote dir that holds web/
#   DEPLOY_URL=https://example.org  # optional: checked after the upload
# tools/deploy.sh --install-hook   runs this after every commit, in the background (local hook, not versioned).
set -eu
cd "$(dirname "$0")/.."
[ -f .deployrc ] && . ./.deployrc
if [ "${1:-}" = "--install-hook" ]; then
  printf '#!/bin/sh\n(tools/deploy.sh >/dev/null 2>&1 &)\n' > .git/hooks/post-commit
  chmod +x .git/hooks/post-commit; echo "post-commit hook installed"; exit 0
fi
: "${DEPLOY_HOST:?set DEPLOY_HOST (env or .deployrc)}" "${DEPLOY_PATH:?set DEPLOY_PATH (env or .deployrc)}"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
tar czf "$T/web-$$.tgz" -C web .
scp -q "$T/web-$$.tgz" "$DEPLOY_HOST:$DEPLOY_PATH/web-$$.tgz"
ssh "$DEPLOY_HOST" "cd $DEPLOY_PATH && rm -rf web.new.$$ web.old.$$ && mkdir web.new.$$ && tar xzf web-$$.tgz -C web.new.$$ && rm web-$$.tgz && { [ ! -d web ] || mv web web.old.$$; } && mv web.new.$$ web && rm -rf web.old.$$"
[ -z "${DEPLOY_URL:-}" ] || echo "deployed: $(curl -s -o /dev/null -w '%{http_code}' "$DEPLOY_URL/") $DEPLOY_URL"
