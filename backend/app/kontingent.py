"""Was ein Nutzer am Tag verbrauchen darf, bevor es Geld kostet.

Gezaehlt wird in einer eigenen Tabelle und nicht an den Nachrichten oder
Quellen: Die kann der Nutzer loeschen, und danach finge der Zaehler von vorn an.
Zaehlen und Buchen ist *ein* Aufruf, damit gleichzeitige Anfragen nicht
denselben Stand sehen (F-64).

Zurueckgebucht wird nichts, auch nicht nach einem Fehler. Bezahlt ist der Aufruf
dann womoeglich trotzdem.
"""

from __future__ import annotations

import logging
from typing import Literal

from fastapi import status
from supabase import Client

from app.errors import ErrorCode, api_error

logger = logging.getLogger(__name__)

ERSCHOEPFT = {
    "frage": ErrorCode.QUESTION_LIMIT_REACHED,
    "upload": ErrorCode.UPLOAD_LIMIT_REACHED,
}


def buchen(service: Client, user_id: str, art: Literal["frage", "upload"], grenze: int) -> None:
    """Bucht eine Einheit oder wirft 429. Eine Grenze von 0 schaltet ab.

    ``user_id`` muss aus dem geprueften Token stammen: Der Service-Client bucht
    fuer jeden, den man ihm nennt.
    """
    if grenze <= 0:
        return
    wartezeit = (
        service.rpc(
            "verbrauch_buchen", {"p_user_id": user_id, "p_art": art, "p_grenze": grenze}
        )
        .execute()
        .data
    )
    if wartezeit == 0:
        return

    logger.warning("Kontingent erschoepft: %s, Grenze %s", art, grenze)
    raise api_error(
        ERSCHOEPFT[art],
        status.HTTP_429_TOO_MANY_REQUESTS,
        headers={"Retry-After": str(wartezeit)},
        limit=grenze,
        retry_after_seconds=wartezeit,
    )
