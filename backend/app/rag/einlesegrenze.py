"""Wie viele Dokumente zugleich eingelesen werden -- und welche gerade dran sind.

Hochgeladen wird schnell, eingelesen langsam: Wer drei Berichte auswaehlt, hat
Sekunden spaeter drei Einlesevorgaenge am Laufen. Die teilen sich das
Token-Kontingent des Einbettungsmodells, und gemessen gingen dabei zwei von drei
Dokumenten verloren (F-51). Deshalb laeuft hoechstens
``INGESTION_CONCURRENCY`` zugleich, die uebrigen warten auf ``pending``.

**Gewartet wird in der Ereignisschleife, nicht in einem Thread.** Synchrone
Endpunkte und Hintergrundaufgaben teilen sich einen Vorrat von 40 Threads. Ein
``threading.Semaphore`` haette jeden Wartenden einen davon gekostet -- bei
vierzig Dateien antwortet dann auch die Quellenliste nicht mehr.

Beides gilt **je Prozess**. Das passt zu dem einen Worker, mit dem die Anwendung
laeuft (E-28). Mit mehreren gaelte die Grenze je Worker, und der Waechter des
einen wuesste nichts von den Wartenden des anderen.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from anyio import CapacityLimiter
from anyio.lowlevel import RunVar

#: Je Ereignisschleife eine Schranke -- so haelt es anyio mit seiner eigenen
#: Thread-Schranke auch. Im Betrieb gibt es genau eine Schleife; als
#: Modulvariable hinge die Schranke in den Tests an einer laengst beendeten.
_schranke: RunVar[CapacityLimiter] = RunVar("einlesegrenze")

#: Quellen, um die sich dieser Prozess gerade kuemmert, wartend oder laufend.
#: Geaendert wird nur in der Ereignisschleife, gelesen auch aus Threads.
_in_obhut: set[str] = set()


@asynccontextmanager
async def einleseplatz(source_id: str, plaetze: int) -> AsyncIterator[None]:
    """Wartet auf einen freien Platz und gibt ihn in jedem Fall wieder her."""
    _in_obhut.add(source_id)
    try:
        try:
            schranke = _schranke.get()
        except LookupError:
            schranke = CapacityLimiter(plaetze)
            _schranke.set(schranke)
        async with schranke:
            yield
    finally:
        _in_obhut.discard(source_id)


def in_obhut(source_id: str) -> bool:
    """Wartet diese Quelle hier auf ihren Platz, oder wird sie gerade gelesen?

    Stirbt der Prozess, ist die Antwort danach fuer jede Quelle nein. Genau
    daran erkennt der Waechter ein abgebrochenes Einlesen.
    """
    return source_id in _in_obhut
