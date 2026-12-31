#!/usr/bin/env bash
# Startet das Frontend im Hintergrund auf Port 4200.
# Aufruf: scripts/frontend-start.sh [Pfad zu einem anderen Worktree]

source "$(dirname "${BASH_SOURCE[0]}")/dienste.sh"

worktree="$(gewaehlter_worktree "${1:-}")"
[ -x "$worktree/frontend/node_modules/.bin/ng" ] ||
    abbruch "Abhaengigkeiten fehlen. Erst: cd $worktree/frontend && npm ci"

starten frontend 4200 http://127.0.0.1:4200/ "$worktree/frontend" \
    node_modules/.bin/ng serve --host 127.0.0.1 --port 4200
