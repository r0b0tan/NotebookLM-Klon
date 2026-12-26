"""Verifikation der Supabase-Zugriffstoken.

Das Token wird **lokal** geprueft, nicht durch einen Aufruf bei Supabase: ein
Netzwerk-Roundtrip pro Anfrage waere langsam und bei einem Ausfall waere die
Autorisierung weg.

Zwei Signaturverfahren werden unterstuetzt, ausgewaehlt anhand des
Token-Headers:

* **RS256/ES256** - der empfohlene Weg. Der oeffentliche Schluessel kommt vom
  JWKS-Endpunkt des Projekts und wird zwischengespeichert.
* **HS256** - der aeltere Weg mit geteiltem Geheimnis. Wird nur verwendet, wenn
  das Token tatsaechlich so signiert ist und ein Secret konfiguriert wurde.

Fehlerhafte oder abgelaufene Token fuehren zu 401 mit einer unspezifischen
Meldung: welche Pruefung genau fehlgeschlagen ist, gehoert ins Log, nicht in
die Antwort.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

_bearer = HTTPBearer(auto_error=False)

ASYMMETRIC_ALGORITHMS = ("RS256", "ES256", "EdDSA")


@dataclass(frozen=True, slots=True)
class CurrentUser:
    """Der authentifizierte Nutzer samt seinem Rohtoken.

    Das Token wird mitgefuehrt, weil die Datenzugriffe damit gegen Supabase
    laufen - so greift Row Level Security auch hinter der API.
    """

    id: str
    email: str | None
    token: str


@lru_cache
def _jwk_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_keys=True, lifespan=600)


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Nicht angemeldet.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _auth_unavailable() -> HTTPException:
    """Der Schluesselendpunkt ist nicht erreichbar - das ist kein 401.

    Ein 401 wuerde dem Nutzer sagen, er sei nicht angemeldet. Das stimmt nicht:
    Sein Token ist in Ordnung, der Server kann es nur gerade nicht pruefen. Die
    Oberflaeche wuerde ihn daraufhin abmelden und zur Anmeldung schicken, wo
    dieselbe Stoerung ihn erneut trifft - aus einer kurzen Stoerung wird so ein
    Datenverlust im Formular und ein unverstaendlicher Ablauf.

    Ein 503 sagt, was zutrifft: spaeter erneut versuchen.
    """
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Die Anmeldung kann gerade nicht geprueft werden.",
        headers={"Retry-After": "5"},
    )


def decode_token(token: str, settings: Settings) -> dict[str, Any]:
    try:
        algorithm = jwt.get_unverified_header(token).get("alg")
    except jwt.PyJWTError as exc:
        logger.info("Token-Header nicht lesbar: %s", exc)
        raise _unauthorized() from exc

    # "iat" wird nicht geprueft, "exp" und "nbf" sehr wohl.
    #
    # Supabase stempelt "iat" mit der Uhr seines eigenen Containers, geprueft
    # wuerde es gegen die Uhr dieses Prozesses. Laufen die beiden um Sekunden
    # auseinander - unter WSL2 springt die Uhr sogar rueckwaerts -, dann ist
    # ein gerade frisch ausgestelltes Token "noch nicht gueltig" und der
    # angemeldete Nutzer sieht "Nicht angemeldet." auf seinem eigenen
    # Notizbuch. Genau so beobachtet, siehe F-11 in docs/fundstuecke.md.
    #
    # Das ist vertretbar, weil "iat" keine Sicherheitsaussage traegt: Es sagt
    # nur, wann das Token entstanden ist, nicht wie lange es gilt. Dass es
    # echt ist, sagt die Signatur; wie lange es gilt, sagen "exp" und "nbf";
    # fuer wen es gilt, sagen "aud" und "iss". Alle vier bleiben scharf. Die
    # naheliegende Alternative - ein pauschales "leeway" - waere schlechter,
    # weil sie auch "exp" um dieselbe Spanne aufweicht und damit abgelaufene
    # Token verlaengert.
    options = {"require": ["exp", "sub"], "verify_iat": False}
    try:
        if algorithm in ASYMMETRIC_ALGORITHMS:
            try:
                key = _jwk_client(settings.jwks_url).get_signing_key_from_jwt(token).key
            except jwt.PyJWKClientError as exc:
                # Nicht als abgelehntes Token behandeln: Hier ist der
                # Schluesselendpunkt das Problem, nicht der Nutzer. Als Fehler
                # geloggt, damit eine Stoerung auffaellt statt sich als
                # scheinbar zufaellige Abmeldung zu tarnen.
                logger.error("JWKS nicht erreichbar oder unbrauchbar: %s", exc)
                raise _auth_unavailable() from exc
            return jwt.decode(
                token,
                key,
                algorithms=list(ASYMMETRIC_ALGORITHMS),
                audience="authenticated",
                issuer=settings.issuer,
                options=options,
            )
        if algorithm == "HS256":
            if not settings.supabase_jwt_secret:
                logger.error("HS256-Token empfangen, aber kein SUPABASE_JWT_SECRET gesetzt")
                raise _unauthorized()
            return jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                issuer=settings.issuer,
                options=options,
            )
    except jwt.PyJWTError as exc:
        logger.info("Token abgelehnt: %s", exc)
        raise _unauthorized() from exc

    logger.info("Token mit nicht unterstuetztem Verfahren %r abgelehnt", algorithm)
    raise _unauthorized()


def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> CurrentUser:
    if credentials is None or not credentials.credentials:
        raise _unauthorized()

    claims = decode_token(credentials.credentials, settings)
    subject = claims.get("sub")
    if not subject:
        raise _unauthorized()

    return CurrentUser(
        id=str(subject),
        email=claims.get("email"),
        token=credentials.credentials,
    )


CurrentUserDep = Annotated[CurrentUser, Depends(current_user)]
