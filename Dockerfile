# Ein Container fuer Oberflaeche und API, siehe E-09.
#
# Zwei Stufen: Node baut das Angular-Bundle, das Laufzeitimage bekommt nur das
# Ergebnis. Node, npm und node_modules bleiben draussen -- sie werden zur
# Laufzeit nicht gebraucht und waeren zusaetzliche Angriffsflaeche.

# --- Stufe 1: Oberflaeche bauen -------------------------------------------
FROM node:24-bookworm-slim AS oberflaeche

WORKDIR /bau

# Erst die Manifeste, dann der Quelltext: So bleibt die npm-Schicht im Cache,
# solange sich nur Code aendert.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./

# `ng build` faehrt die Produktionskonfiguration: Die Pruefseite wird
# herausgetauscht (fileReplacements) und spike/** nicht als Asset kopiert.
RUN npx ng build

# --- Stufe 2: Laufzeit ------------------------------------------------------
FROM python:3.12-slim-bookworm AS laufzeit

# PYTHONDONTWRITEBYTECODE: kein .pyc-Muell in einem Dateisystem, das ohnehin
# wegfaellt. PYTHONUNBUFFERED: Logzeilen erscheinen sofort, nicht erst beim
# Puffern -- sonst fehlt im Fehlerfall genau die letzte Zeile.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    FRONTEND_DIST=/opt/oberflaeche

# Ohne [dev]: pytest, ruff und reportlab gehoeren nicht in ein Laufzeitimage.
#
# Installiert wird aus /bau, das danach verschwindet. Bliebe der Quelltext
# liegen, laege das Paket zweimal im Image -- einmal installiert, einmal als
# Kopie -- und welche von beiden `uvicorn app.main:app` importiert, haengt
# dann am Arbeitsverzeichnis. Genau diese Frage soll sich im Betrieb nie
# stellen. Mit entfernt werden build/ und egg-info/, die pip beim Bauen im
# Quellverzeichnis anlegt.
COPY backend/pyproject.toml /bau/backend/pyproject.toml
COPY backend/app /bau/backend/app
RUN pip install --no-cache-dir --root-user-action=ignore /bau/backend && rm -rf /bau

# Bewusst ein Verzeichnis ohne Inhalt: Das Paket kommt aus site-packages, nicht
# aus dem Arbeitsverzeichnis.
WORKDIR /opt/app

COPY --from=oberflaeche /bau/dist/frontend/browser /opt/oberflaeche

# Nicht als root. Das Image schreibt nirgends hin; die Verzeichnisse bleiben
# deshalb root-eigen und nur lesbar.
# Kein --system: Dessen UID-Bereich endet bei 999, und eine hoehere UID
# quittiert useradd mit einer Warnung. Eine Warnung im Build-Log, die man
# ignorieren soll, ist eine Warnung zu viel.
RUN useradd --create-home --uid 10001 anwendung
USER anwendung

EXPOSE 8000

# Ein Worker, mit Absicht. Das Einlesen einer Quelle laeuft als
# BackgroundTask im selben Prozess (app/api/sources.py). Mehrere Worker
# brechen daran zwar nichts -- der Zustand liegt in der Datenbank, und eine
# abgebrochene Verarbeitung wird nach INGESTION_TIMEOUT_SECONDS wieder
# freigegeben --, aber der Container saehe dann nach einer Skalierung aus, die
# er nicht hat. Wer mehr braucht, skaliert den Container, nicht den Worker.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
