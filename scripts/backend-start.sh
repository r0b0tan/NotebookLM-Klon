#!/usr/bin/env bash
# Startet das Backend im Hintergrund auf Port 8000.
# Aufruf: scripts/backend-start.sh [Pfad zu einem anderen Worktree]

source "$(dirname "${BASH_SOURCE[0]}")/dienste.sh"

worktree="$(gewaehlter_worktree "${1:-}")"
umgebung="$(aus_worktree_oder_haupt "$worktree" .env)"
python="$(aus_worktree_oder_haupt "$worktree" .venv/bin/python)"

set -a
source "$umgebung"
set +a

# Der Port steht auch in frontend/proxy.conf.json.
starten backend 8000 http://127.0.0.1:8000/api/health "$worktree/backend" \
    "$python" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
