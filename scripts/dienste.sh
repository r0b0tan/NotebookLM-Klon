# Gemeinsame Funktionen der Start- und Stopp-Skripte. Wird eingebunden, nicht
# aufgerufen.

set -euo pipefail

abbruch() {
    echo "Fehler: $*" >&2
    exit 1
}

for werkzeug in git ss curl setsid; do
    command -v "$werkzeug" >/dev/null || abbruch "$werkzeug fehlt."
done

git_verzeichnis() {
    git -C "$1" rev-parse --path-format=absolute --git-common-dir 2>/dev/null
}

SKRIPTE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Alle Worktrees teilen sich dieses Verzeichnis. Daran wird erkannt, ob ein
# Prozess zu diesem Repository gehoert.
REPO_GIT="$(git_verzeichnis "$SKRIPTE")" || abbruch "$SKRIPTE liegt in keinem Git-Repository."
HAUPT="$(dirname "$REPO_GIT")"

# Wurzel des Worktrees, in dem ein Verzeichnis liegt. Schlaegt fehl, wenn es
# nicht zu diesem Repository gehoert.
worktree_von() {
    [ "$(git_verzeichnis "$1")" = "$REPO_GIT" ] && git -C "$1" rev-parse --show-toplevel
}

# Der als Argument genannte Worktree, sonst der, in dem die Skripte liegen.
gewaehlter_worktree() {
    worktree_von "${1:-$SKRIPTE}" || abbruch "$1 ist kein Worktree dieses Repositorys."
}

# .env und .venv gibt es meist nur im Hauptverzeichnis, nicht je Worktree.
aus_worktree_oder_haupt() {
    local ort
    for ort in "$1/$2" "$HAUPT/$2"; do
        [ -e "$ort" ] && { echo "$ort"; return; }
    done
    abbruch "$2 fehlt, sowohl in $1 als auch in $HAUPT."
}

port_belegt() {
    [ -n "$(ss -ltnH "sport = :$1")" ]
}

# Leer, wenn der Prozess einem anderen Nutzer gehoert (etwa Docker).
pid_auf_port() {
    ss -ltnHp "sport = :$1" | grep -oP 'pid=\K[0-9]+' | sort -u | head -n 1 || true
}

# starten <name> <port> <pruef-url> <verzeichnis> <befehl...>
starten() {
    local name="$1" port="$2" url="$3" verzeichnis="$4"
    shift 4

    if port_belegt "$port"; then
        local vorhanden herkunft
        vorhanden="$(pid_auf_port "$port")"
        herkunft="$(worktree_von "/proc/${vorhanden:-0}/cwd")" || herkunft="fremder Prozess"
        abbruch "Port $port ist schon belegt (PID ${vorhanden:-unbekannt}, $herkunft)."
    fi

    local protokoll="${TMPDIR:-/tmp}/notebooklm-$name.log"
    : >"$protokoll"
    chmod 600 "$protokoll"

    # setsid: Der Dienst laeuft weiter, wenn das Terminal geschlossen wird.
    (cd "$verzeichnis" && exec setsid "$@") </dev/null >"$protokoll" 2>&1 &
    local pid=$!

    echo "$name startet aus $verzeichnis ..."
    for _ in $(seq 1 120); do
        if ! kill -0 "$pid" 2>/dev/null; then
            tail -n 20 "$protokoll" >&2
            abbruch "$name ist beim Start abgebrochen. Protokoll: $protokoll"
        fi
        if curl -fs --noproxy '*' -m 2 -o /dev/null "$url"; then
            echo "$name laeuft: http://127.0.0.1:$port (PID $pid)"
            echo "Protokoll: $protokoll"
            return
        fi
        sleep 1
    done
    abbruch "$name (PID $pid) antwortet nach zwei Minuten nicht. Protokoll: $protokoll"
}

# beenden <name> <port>
beenden() {
    local name="$1" port="$2" pid herkunft

    if ! port_belegt "$port"; then
        echo "$name laeuft nicht, Port $port ist frei."
        return
    fi

    pid="$(pid_auf_port "$port")"
    [ -n "$pid" ] || abbruch "Port $port gehoert dem Prozess eines anderen Nutzers. Nichts beendet."
    herkunft="$(worktree_von "/proc/$pid/cwd")" ||
        abbruch "Auf Port $port laeuft etwas anderes (PID $pid: $(ps -o args= -p "$pid")). Nichts beendet."

    kill -TERM "$pid"
    for _ in $(seq 1 30); do
        if ! kill -0 "$pid" 2>/dev/null && ! port_belegt "$port"; then
            echo "$name beendet (PID $pid, $herkunft)."
            return
        fi
        sleep 0.5
    done
    abbruch "$name (PID $pid) ist nach 15 Sekunden nicht beendet. Notfalls: kill -9 $pid"
}
