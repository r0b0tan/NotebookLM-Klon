#!/usr/bin/env bash
# Beendet das Backend auf Port 8000, gleich aus welchem Worktree es laeuft.

source "$(dirname "${BASH_SOURCE[0]}")/dienste.sh"

beenden backend 8000
