"""Tests fuer die Tokenpruefung, ohne laufendes Supabase.

Der Schwerpunkt liegt auf der Unterscheidung, die hier am leichtesten
verlorengeht: Ein **abgelehntes Token** ist etwas anderes als ein **nicht
erreichbarer Schluesselendpunkt**. Beides als 401 zu behandeln ist bequem und
falsch - der zweite Fall meldet dem Nutzer, er sei nicht angemeldet, obwohl
sein Token in Ordnung ist.

Der zweite Schwerpunkt ist die Uhrzeit: Ein Unterschied zwischen der Uhr von
Supabase und der dieses Prozesses darf einen angemeldeten Nutzer nicht
abmelden - die Gueltigkeitsdauer des Tokens muss davon aber unberuehrt
bleiben.
"""

from __future__ import annotations

import datetime as dt

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import HTTPException

from app.auth import decode_token
from app.config import Settings

ISSUER = "http://127.0.0.1:59999/auth/v1"


@pytest.fixture
def settings(monkeypatch) -> Settings:
    for name, wert in {
        "SUPABASE_URL": "http://127.0.0.1:59999",
        "SUPABASE_ANON_KEY": "anon",
        "SUPABASE_SERVICE_ROLE_KEY": "service",
        "SUPABASE_JWT_SECRET": "geheim",
    }.items():
        monkeypatch.setenv(name, wert)
    return Settings()  # type: ignore[call-arg]


def _hs256(settings: Settings, **ueberschreiben) -> str:
    claims = {
        "sub": "11111111-1111-1111-1111-111111111111",
        "aud": "authenticated",
        "iss": settings.issuer,
        "exp": dt.datetime.now(dt.UTC) + dt.timedelta(hours=1),
        "email": "wer@example.test",
    }
    claims.update(ueberschreiben)
    return jwt.encode(claims, settings.supabase_jwt_secret, algorithm="HS256")


# --- Gueltige Token --------------------------------------------------------


def test_gueltiges_hs256_token_wird_angenommen(settings):
    claims = decode_token(_hs256(settings), settings)
    assert claims["sub"] == "11111111-1111-1111-1111-111111111111"
    assert claims["email"] == "wer@example.test"


# --- Abgelehnte Token: 401 -------------------------------------------------


@pytest.mark.parametrize(
    "token",
    ["", "kein.jwt", "a.b.c", "Bearer etwas"],
)
def test_unlesbares_token_ergibt_401(settings, token):
    with pytest.raises(HTTPException) as fehler:
        decode_token(token, settings)
    assert fehler.value.status_code == 401


def test_abgelaufenes_token_ergibt_401(settings):
    abgelaufen = _hs256(settings, exp=dt.datetime.now(dt.UTC) - dt.timedelta(minutes=1))
    with pytest.raises(HTTPException) as fehler:
        decode_token(abgelaufen, settings)
    assert fehler.value.status_code == 401


def test_fremd_signiertes_token_ergibt_401(settings):
    fremd = jwt.encode(
        {
            "sub": "22222222-2222-2222-2222-222222222222",
            "aud": "authenticated",
            "iss": settings.issuer,
            "exp": dt.datetime.now(dt.UTC) + dt.timedelta(hours=1),
        },
        "ein voellig anderes Geheimnis",
        algorithm="HS256",
    )
    with pytest.raises(HTTPException) as fehler:
        decode_token(fremd, settings)
    assert fehler.value.status_code == 401


def test_falscher_aussteller_ergibt_401(settings):
    with pytest.raises(HTTPException) as fehler:
        decode_token(_hs256(settings, iss="https://boeser-dienst.example"), settings)
    assert fehler.value.status_code == 401


def test_falsches_publikum_ergibt_401(settings):
    with pytest.raises(HTTPException) as fehler:
        decode_token(_hs256(settings, aud="anon"), settings)
    assert fehler.value.status_code == 401


def test_token_ohne_ablauf_ergibt_401(settings):
    """Ein Token ohne exp waere unbegrenzt gueltig."""
    ohne_exp = jwt.encode(
        {"sub": "33333333-3333-3333-3333-333333333333", "aud": "authenticated",
         "iss": settings.issuer},
        settings.supabase_jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(HTTPException) as fehler:
        decode_token(ohne_exp, settings)
    assert fehler.value.status_code == 401


def test_none_algorithmus_wird_abgelehnt(settings):
    """Der klassische Angriff: alg=none macht jede Signatur ueberfluessig."""
    manipuliert = jwt.encode(
        {"sub": "4", "aud": "authenticated", "iss": settings.issuer,
         "exp": dt.datetime.now(dt.UTC) + dt.timedelta(hours=1)},
        key="",
        algorithm="none",
    )
    with pytest.raises(HTTPException) as fehler:
        decode_token(manipuliert, settings)
    assert fehler.value.status_code == 401


def test_hs256_ohne_konfiguriertes_secret_ergibt_401(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:59999")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service")
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    ohne_secret = Settings(_env_file=None)  # type: ignore[call-arg]
    assert ohne_secret.supabase_jwt_secret is None

    token = jwt.encode(
        {"sub": "5", "aud": "authenticated", "iss": ISSUER,
         "exp": dt.datetime.now(dt.UTC) + dt.timedelta(hours=1)},
        "irgendwas",
        algorithm="HS256",
    )
    with pytest.raises(HTTPException) as fehler:
        decode_token(token, ohne_secret)
    assert fehler.value.status_code == 401


# --- Abweichende Uhren ------------------------------------------------------


def test_token_mit_iat_in_der_zukunft_wird_angenommen(settings):
    """Eine vorgehende Uhr bei Supabase darf niemanden abmelden.

    GoTrue stempelt "iat" mit der Uhr seines Containers, geprueft wuerde es
    gegen die Uhr dieses Prozesses. Vor der Korrektur quittierte PyJWT das
    woertlich mit "The token is not yet valid (iat)" - und die Oberflaeche
    zeigte "Nicht angemeldet." auf einem eigenen Notizbuch. Siehe F-11.
    """
    vorgestellt = _hs256(settings, iat=dt.datetime.now(dt.UTC) + dt.timedelta(minutes=5))
    claims = decode_token(vorgestellt, settings)
    assert claims["sub"] == "11111111-1111-1111-1111-111111111111"


def test_abgelaufenes_token_bleibt_abgelehnt_trotz_iat_in_der_zukunft(settings):
    """Die Abgrenzung nach oben: Nur "iat" wird nachgesehen, "exp" nicht.

    Ein pauschales "leeway" haette genau diesen Test rot gemacht - es haette
    auch den Ablauf um dieselbe Spanne verschoben.
    """
    widerspruechlich = _hs256(
        settings,
        iat=dt.datetime.now(dt.UTC) + dt.timedelta(minutes=5),
        exp=dt.datetime.now(dt.UTC) - dt.timedelta(minutes=1),
    )
    with pytest.raises(HTTPException) as fehler:
        decode_token(widerspruechlich, settings)
    assert fehler.value.status_code == 401


def test_nbf_in_der_zukunft_bleibt_abgelehnt(settings):
    """"nbf" sagt zu, ab wann das Token gelten soll - das bleibt bindend."""
    noch_nicht = _hs256(settings, nbf=dt.datetime.now(dt.UTC) + dt.timedelta(hours=1))
    with pytest.raises(HTTPException) as fehler:
        decode_token(noch_nicht, settings)
    assert fehler.value.status_code == 401


# --- Schluesselendpunkt nicht erreichbar: 503 ------------------------------


def test_unerreichbarer_jwks_endpunkt_ergibt_503(settings):
    """Nicht 401.

    Das Token ist in Ordnung, nur der Server kann es gerade nicht pruefen. Ein
    401 wuerde die Oberflaeche veranlassen, den Nutzer abzumelden und zur
    Anmeldung zu schicken - wo ihn dieselbe Stoerung erneut trifft.

    Der Port 59999 ist bewusst tot; der Aufruf laeuft in einen Verbindungs-
    fehler, nicht in ein Timeout.
    """
    from app.auth import _jwk_client

    _jwk_client.cache_clear()

    schluessel = ec.generate_private_key(ec.SECP256R1())
    token = jwt.encode(
        {"sub": "6", "aud": "authenticated", "iss": settings.issuer,
         "exp": dt.datetime.now(dt.UTC) + dt.timedelta(hours=1)},
        schluessel,
        algorithm="ES256",
        headers={"kid": "unbekannt"},
    )

    with pytest.raises(HTTPException) as fehler:
        decode_token(token, settings)
    assert fehler.value.status_code == 503, (
        "Ein nicht erreichbarer Schluesselendpunkt darf nicht als 'nicht "
        "angemeldet' erscheinen"
    )
    assert "Retry-After" in (fehler.value.headers or {})

    _jwk_client.cache_clear()
