"""``konten_produktiv.py`` gegen eine echte Nutzerverwaltung.

Die Unit-Tests nehmen an, dass GoTrue eine vergebene Adresse mit
``email_exists`` und einen falschen Schluessel mit 401 oder 403 quittiert. Hier
steht, ob das stimmt.
"""

from __future__ import annotations

import importlib.util
import re
import uuid
from pathlib import Path

import pytest
from supabase import create_client

pytestmark = pytest.mark.integration

PFAD = Path(__file__).resolve().parents[2] / "scripts" / "konten_produktiv.py"


def _skript():
    spezifikation = importlib.util.spec_from_file_location("konten_produktiv", PFAD)
    assert spezifikation and spezifikation.loader
    modul = importlib.util.module_from_spec(spezifikation)
    spezifikation.loader.exec_module(modul)
    return modul


skript = _skript()


def _anmelden(settings, adresse: str, passwort: str) -> str:
    client = create_client(settings.supabase_url, settings.supabase_anon_key)
    antwort = client.auth.sign_in_with_password({"email": adresse, "password": passwort})
    return antwort.user.id


def test_zweiter_lauf_laesst_das_konto_unberuehrt(settings, service, capsys):
    # Grossbuchstaben, weil GoTrue Adressen klein ablegt: Auch dann muss der
    # zweite Lauf das Konto wiedererkennen.
    adresse = f"Produktiv-{uuid.uuid4().hex[:12]}@example.test"

    skript.konten_anlegen(service, [adresse])
    treffer = re.search(r"Passwort: (\S+)", capsys.readouterr().out)
    assert treffer, "Das Skript hat kein Passwort ausgegeben"
    nutzer_id = _anmelden(settings, adresse, treffer[1])

    try:
        skript.konten_anlegen(service, [adresse])
        assert "Passwort: " not in capsys.readouterr().out
        assert _anmelden(settings, adresse, treffer[1]) == nutzer_id
    finally:
        service.auth.admin.delete_user(nutzer_id)


def test_der_oeffentliche_schluessel_wird_erkannt(settings):
    oeffentlich = create_client(settings.supabase_url, settings.supabase_anon_key)
    adresse = f"produktiv-{uuid.uuid4().hex[:12]}@example.test"

    with pytest.raises(skript.Abbruch, match="darf keine Konten anlegen"):
        skript.konten_anlegen(oeffentlich, [adresse])
