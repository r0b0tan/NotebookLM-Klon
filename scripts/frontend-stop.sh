#!/usr/bin/env bash
# Beendet das Frontend auf Port 4200, gleich aus welchem Worktree es laeuft.

source "$(dirname "${BASH_SOURCE[0]}")/dienste.sh"

beenden frontend 4200
