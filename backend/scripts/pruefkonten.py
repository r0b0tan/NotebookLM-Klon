"""Legt die beiden Pruefkonten an, mit denen die Anwendung bedient wird.

Es gibt bewusst keine Registrierung in der Oberflaeche (E-17): Eine offene
Anmeldung waere Missbrauchsflaeche ohne Gegenwert fuer diese Aufgabe. Die
Konten der Pruefenden werden damit angelegt.

Das Skript ist wiederholbar: Ein vorhandenes Pruefkonto bekommt nur ein neues
Passwort, es entsteht kein zweites.

**Dieses Skript schreibt mit dem Service-Role-Key in die Nutzerverwaltung.**
Mit der falschen ``.env`` wuerde es die Passwoerter echter Konten
zuruecksetzen - und es laeuft automatisch vor jedem Browsertestlauf. Deshalb
drei Schranken:

1. ``PRUEFKONTEN_ZIEL`` muss die Ziel-URL *woertlich* nennen. Ein Flag wie
   ``ERLAUBT=1`` haette hier nichts genuetzt: Es waere aus einer Shell in die
   naechste gewandert und haette dann fuer eine ganz andere Instanz gegolten.
   Wer Produktion treffen will, muss deren URL hinschreiben.
2. Die Passwoerter kommen aus der Umgebung. Fest eingebaute Passwoerter stehen
   im Repository und damit spaeter auf einer erreichbaren Instanz.
3. Ein vorhandenes Konto wird nur angefasst, wenn es die Markierung
   ``pruefkonto`` traegt. Ein echtes Konto mit derselben Adresse bleibt
   unberuehrt - das Skript bricht dann ab, statt es zu uebernehmen.

Aufruf:
    set -a; source .env; set +a
    ./.venv/bin/python backend/scripts/pruefkonten.py

Mit ``--daten-loeschen`` werden zusaetzlich alle Notizbuecher der Pruefkonten
entfernt. Das brauchen die Browsertests: Ihre Aufraeumschritte laufen am Ende
eines Tests, nach einem Fehlschlag also gar nicht. Altlasten fuellen dann das
Fragenkontingent, und ein Lauf haengt von der Vorgeschichte des vorherigen ab.

Bewusst nicht im Normalfall: Gegen die Instanz der Abgabe loeschte das Skript
sonst die Arbeit der Pruefenden, waehrend sie noch daran sitzen.
"""

from __future__ import annotations

import sys
from collections.abc import Mapping
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

#: Adresse und Name der Umgebungsvariable mit dem zugehoerigen Passwort.
#: ``.test`` ist laut RFC 2606 reserviert und kann niemandem gehoeren.
KONTEN = [
    ("pruefer1@example.test", "PRUEFER1_PASSWORT"),
    ("pruefer2@example.test", "PRUEFER2_PASSWORT"),
]

#: Markierung in den Nutzer-Metadaten. Nur so markierte Konten werden
#: ueberschrieben.
MARKIERUNG = "pruefkonto"


class Abbruch(Exception):
    """Eine Schranke hat gegriffen. Die Meldung sagt, welche."""


def ziel_pruefen(umgebung: Mapping[str, str], url: str) -> None:
    """Stellt sicher, dass die Zielinstanz ausdruecklich benannt wurde."""
    benannt = (umgebung.get("PRUEFKONTEN_ZIEL") or "").strip().rstrip("/")
    if not benannt:
        raise Abbruch(
            "PRUEFKONTEN_ZIEL ist nicht gesetzt. Dieses Skript setzt Passwoerter "
            "in der Nutzerverwaltung zurueck und laeuft nur gegen eine "
            "ausdruecklich benannte Testinstanz.\n"
            f"Zum Freigeben der jetzt eingestellten Instanz:\n"
            f'    export PRUEFKONTEN_ZIEL="{url.rstrip("/")}"'
        )
    if benannt != url.strip().rstrip("/"):
        raise Abbruch(
            "PRUEFKONTEN_ZIEL passt nicht zu SUPABASE_URL. Es wird nichts "
            "geaendert.\n"
            f"    freigegeben:  {benannt}\n"
            f"    eingestellt:  {url.strip().rstrip('/')}"
        )


def passwoerter_lesen(umgebung: Mapping[str, str]) -> list[tuple[str, str]]:
    """Liest die Passwoerter aus der Umgebung - ohne Ausweichwert."""
    paare: list[tuple[str, str]] = []
    fehlend: list[str] = []
    for email, variable in KONTEN:
        passwort = umgebung.get(variable) or ""
        if len(passwort) < 12:
            fehlend.append(variable)
        else:
            paare.append((email, passwort))
    if fehlend:
        raise Abbruch(
            "Es fehlen Passwoerter in der Umgebung (mindestens 12 Zeichen): "
            + ", ".join(fehlend)
            + ".\nSiehe .env.example. Im Repository stehen bewusst keine."
        )
    return paare


#: Wie viele Konten eine Seite der Nutzerverwaltung fasst. GoTrue liefert
#: hoechstens so viele auf einmal.
SEITENGROESSE = 50


def konten_durchblaettern(service) -> dict[str, object]:
    """Holt *alle* Konten, nicht nur die erste Seite.

    ``list_users()`` ohne Argumente liefert 50 Eintraege und sieht dabei aus wie
    eine vollstaendige Liste. Nach genuegend Integrationstestlaeufen standen in
    der lokalen Instanz 84 Wegwerfkonten -- und die Pruefkonten rutschten auf
    Seite 2. Das Skript hielt sie fuer neu, rief ``create_user`` auf und brach
    mit "A user with this email address has already been registered" ab.

    Ein Fehler, den erst die Datenmenge sichtbar macht: Mit weniger als 50
    Konten verhaelt sich die ungeblaetterte Abfrage genau richtig.
    """
    gefunden: dict[str, object] = {}
    seite = 1
    while True:
        stapel = service.auth.admin.list_users(page=seite, per_page=SEITENGROESSE)
        for nutzer in stapel:
            if nutzer.email:
                gefunden[nutzer.email] = nutzer
        if len(stapel) < SEITENGROESSE:
            return gefunden
        seite += 1


def ist_pruefkonto(metadaten: Mapping[str, object] | None) -> bool:
    """Traegt das vorhandene Konto die Markierung dieses Skripts?"""
    return bool((metadaten or {}).get(MARKIERUNG))


def notizbuecher_loeschen(service, nutzer_id: str) -> int:
    """Entfernt alle Notizbuecher eines Kontos; die Inhalte haengen daran.

    Nachrichten, Quellen, Chunks und Zitate verschwinden ueber ``on delete
    cascade`` mit. Die Dateien im Storage bleiben liegen - sie kosten nichts und
    sind ohne Datenbankzeile nicht mehr erreichbar.
    """
    zeilen = service.table("notebooks").select("id").eq("owner_id", nutzer_id).execute().data
    ids = [zeile["id"] for zeile in zeilen or []]
    if ids:
        service.table("notebooks").delete().in_("id", ids).execute()
    # Das Kontingent ueberlebt die Notizbuecher mit Absicht (F-64). Hier muss es
    # mit weg, sonst scheitert ein Browserlauf an den Fragen des vorherigen.
    service.table("verbrauch").delete().eq("user_id", nutzer_id).execute()
    return len(ids)


def main(argv: list[str] | None = None) -> int:
    import os

    argumente = argv if argv is not None else sys.argv[1:]
    daten_loeschen = "--daten-loeschen" in argumente

    sys.path.insert(0, str(ROOT / "backend"))
    from app.config import Settings
    from app.db import service_client

    settings = Settings()  # type: ignore[call-arg]

    try:
        ziel_pruefen(os.environ, settings.supabase_url)
        paare = passwoerter_lesen(os.environ)
    except Abbruch as abbruch:
        print(f"Abgebrochen: {abbruch}", file=sys.stderr)
        return 2

    service = service_client(settings)
    vorhanden = konten_durchblaettern(service)

    for email, passwort in paare:
        nutzer = vorhanden.get(email)
        if nutzer is None:
            service.auth.admin.create_user(
                {
                    "email": email,
                    "password": passwort,
                    "email_confirm": True,
                    "user_metadata": {MARKIERUNG: True},
                }
            )
            print(f"angelegt      {email}")
            continue

        if not ist_pruefkonto(getattr(nutzer, "user_metadata", None)):
            print(
                f"Abgebrochen: {email} existiert auf dieser Instanz, ist aber "
                f"nicht als {MARKIERUNG} markiert. Das Skript fasst fremde "
                "Konten nicht an.",
                file=sys.stderr,
            )
            return 2

        service.auth.admin.update_user_by_id(
            nutzer.id, {"password": passwort, "email_confirm": True}
        )
        print(f"aktualisiert  {email}")
        if daten_loeschen:
            entfernt = notizbuecher_loeschen(service, nutzer.id)
            print(f"              {entfernt} Notizbuecher entfernt")

    # Passwoerter werden nicht ausgegeben: Die Ausgabe landet in Testprotokollen
    # und in der CI. Wer sie braucht, hat sie gesetzt.
    print(f"Zielinstanz: {settings.supabase_url}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
