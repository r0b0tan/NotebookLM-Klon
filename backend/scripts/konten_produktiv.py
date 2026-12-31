"""Legt die Konten der Produktivinstanz an: die beiden Pruefkonten und das eigene.

Von Hand gestartet, einmal je Instanz. Es fragt alles ab, was es braucht, und
liest bewusst keine ``.env``: Zugangsdaten der Produktivinstanz, die dort
stehen, traefe spaeter auch ein Browsertestlauf (F-13).

**Abgrenzung zu** ``pruefkonten.py``: Das laeuft vor jedem Browsertest und setzt
Passwoerter zurueck. Dieses Skript legt nur an. Ein vorhandenes Konto bleibt,
wie es ist, und die neuen Konten tragen die Markierung ``pruefkonto`` nicht --
``pruefkonten.py`` bricht vor ihnen ab, statt sie zu uebernehmen.

Vorher muss die Registrierung in Supabase abgeschaltet sein, sonst bricht das
Skript ab. Dass die Oberflaeche keine anbietet (E-17), genuegt nicht: URL und
Anon-Key liefert ``/api/config`` ohne Anmeldung aus, und damit laesst sich der
Signup-Endpunkt direkt ansprechen. Jedes so entstandene Konto haette ein eigenes
Fragenkontingent auf Kosten des Betreibers.

Aufruf:
    ./.venv/bin/python backend/scripts/konten_produktiv.py
"""

from __future__ import annotations

import secrets
import sys
from collections.abc import Iterable
from getpass import getpass
from urllib.parse import urlsplit

import httpx
from supabase import AuthError, Client, create_client

#: Dieselben Adressen wie in ``pruefkonten.py``, damit die Anleitung fuer die
#: Pruefenden auf jeder Instanz stimmt.
PRUEFER = ("pruefer1@example.test", "pruefer2@example.test")


class Abbruch(Exception):
    """Es geht nicht weiter. Die Meldung sagt, warum und was zu tun ist."""


def url_pruefen(eingabe: str) -> str:
    """Nimmt nur die Adresse des Projekts selbst an.

    Naheliegend ist, die Adresse aus der Browserzeile des Dashboards zu
    kopieren. Die hat einen Pfad und gehoert nicht zum Projekt.
    """
    url = eingabe.strip().rstrip("/")
    try:
        teile = urlsplit(url)
    except ValueError as fehler:
        raise Abbruch(f"Die Projekt-URL ist nicht lesbar: {fehler}") from fehler
    lokal = teile.scheme == "http" and teile.hostname in ("127.0.0.1", "localhost")
    if not teile.hostname or not (teile.scheme == "https" or lokal):
        raise Abbruch("Die Projekt-URL muss mit https:// beginnen.")
    if teile.path or teile.query or teile.fragment:
        raise Abbruch(
            "Das ist nicht die Projekt-URL. Gesucht ist die Form "
            "https://<projekt-ref>.supabase.co, ohne Pfad dahinter."
        )
    return url


def adresse_pruefen(eingabe: str) -> str:
    adresse = eingabe.strip()
    name, _, domain = adresse.partition("@")
    if not name or "." not in domain or " " in adresse:
        raise Abbruch(f"Keine gueltige E-Mail-Adresse: {adresse!r}")
    return adresse


def registrierung_pruefen(url: str, schluessel: str) -> None:
    """Bricht ab, solange sich Fremde selbst ein Konto anlegen koennen."""
    try:
        antwort = httpx.get(f"{url}/auth/v1/settings", headers={"apikey": schluessel}, timeout=10)
        antwort.raise_for_status()
        geschlossen = antwort.json().get("disable_signup") is True
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as fehler:
        raise Abbruch(
            f"Die Einstellungen von {url} sind nicht lesbar. Stimmen URL und "
            f"Schluessel?\n    {fehler}"
        ) from fehler
    if not geschlossen:
        raise Abbruch(
            "Die Registrierung ist offen, jeder koennte sich ein Konto anlegen.\n"
            "Im Supabase-Dashboard abschalten und das Skript erneut starten:\n"
            "    Authentication -> Sign In / Providers -> Allow new users to sign up"
        )


def konten_anlegen(service: Client, adressen: Iterable[str]) -> int:
    """Legt fehlende Konten an, laesst vorhandene unberuehrt und zaehlt die neuen.

    Jedes Passwort wird sofort nach dem Anlegen ausgegeben, nicht gesammelt am
    Ende: Scheitert das zweite Konto, waere das Passwort des ersten sonst
    verloren. Dasselbe gilt, wenn nur die Antwort ausbleibt: Das Konto kann dann
    entstanden sein, und der naechste Lauf zeigte sein Passwort nicht mehr.
    """
    neu = 0
    for adresse in adressen:
        passwort = secrets.token_urlsafe(18)
        try:
            service.auth.admin.create_user(
                {"email": adresse, "password": passwort, "email_confirm": True}
            )
        # ``httpx.HTTPError`` zusaetzlich: Bis supabase 2.33 reicht die Bibliothek
        # Netzfehler unverpackt durch, und ``pyproject.toml`` laesst das zu.
        except (AuthError, httpx.HTTPError) as fehler:
            status = getattr(fehler, "status", None) or 0
            if getattr(fehler, "code", None) == "email_exists":
                print(f"vorhanden, unveraendert  {adresse}")
                continue
            if status in (401, 403):
                raise Abbruch(
                    "Der Schluessel darf keine Konten anlegen. Gebraucht wird der "
                    "Secret Key (sb_secret_...) oder der Service-Role-Key, nicht "
                    "der oeffentliche."
                ) from fehler
            if 400 <= status < 500:
                raise Abbruch(f"{adresse} wurde nicht angelegt: {fehler}") from fehler
            print(f"unklar                   {adresse}   Passwort: {passwort}")
            raise Abbruch(
                f"Ob {adresse} angelegt wurde, ist unklar: {fehler}\n"
                "Passwort oben aufheben und das Skript erneut starten:\n"
                "    'angelegt'   -> es gilt das neue Passwort\n"
                "    'vorhanden'  -> es gilt das oben, ausser das Konto gab es schon vorher"
            ) from fehler
        print(f"angelegt                 {adresse}   Passwort: {passwort}")
        neu += 1
    return neu


def main() -> int:
    try:
        url = url_pruefen(input("Projekt-URL (https://<projekt-ref>.supabase.co): "))
        schluessel = getpass("Secret Key oder Service-Role-Key (unsichtbar): ").strip()
        eigene = adresse_pruefen(input("Deine E-Mail-Adresse: "))
        registrierung_pruefen(url, schluessel)
        print()
        neu = konten_anlegen(create_client(url, schluessel), [*PRUEFER, eigene])
    except Abbruch as abbruch:
        print(f"\nAbgebrochen: {abbruch}", file=sys.stderr)
        return 2

    if neu:
        print(
            "\nDie Passwoerter stehen nur hier. Jetzt in den Passwortmanager uebernehmen;"
            "\ndie Anwendung kann sie weder anzeigen noch aendern."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
