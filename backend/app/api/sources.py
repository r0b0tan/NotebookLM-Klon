"""Quellen: Upload, Auflistung und Zugriff auf die Datei.

Der Upload laeuft bewusst durch die API und nicht direkt vom Browser in den
Storage: so gibt es einen einzigen Kontrollpunkt fuer Dateityp, Groesse und
spaeter Rate Limiting, *bevor* irgendetwas gespeichert wird.

Arbeitsteilung der beiden Supabase-Clients:

* Die Eigentumspruefung des Notebooks laeuft ueber den **Nutzer-Client** - sie
  wird damit von Row Level Security entschieden, nicht von einer if-Abfrage.
* Das Schreiben in Storage und in die Tabelle `sources` laeuft ueber den
  **Service-Client**, weil Nutzer diese Tabelle nicht selbst beschreiben
  duerfen. Voraussetzung dafuer ist die vorangegangene Pruefung.
"""

from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import HTTPException
from pydantic import BaseModel, Field
from storage3.types import URLOptions

from app.auth import CurrentUserDep
from app.config import Settings, get_settings
from app.db import service_client, user_client
from app.errors import DAUERHAFTE_FEHLER, MESSAGES, ErrorCode, api_error, not_found
from app.kontingent import buchen
from app.rag.einlesegrenze import einleseplatz, in_obhut
from app.rag.ingest import FORTSCHRITT_LEER, IngestionError, ingest_source
from app.rag.llm import embedding_kennung

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["sources"])

SettingsDep = Annotated[Settings, Depends(get_settings)]

PDF_MAGIC = b"%PDF-"
CHUNK = 64 * 1024

#: Der Unique-Index, der dieselbe Datei im selben Notizbuch nur einmal zulaesst.
#: Steht hier, weil der Name in der Fehlermeldung von Postgres auftaucht und
#: damit den Dublettenfall von jedem anderen Schreibfehler trennt.
DUBLETTEN_INDEX = "sources_dublette_idx"

#: SQLSTATE fuer unique_violation.
UNIQUE_VERLETZT = "23505"

FIELDS = (
    "id, notebook_id, filename, status, error_code, page_count, byte_size, "
    "phase, phase_fertig, phase_gesamt, created_at, updated_at"
)


class SourceOut(BaseModel):
    id: str
    notebook_id: str
    filename: str
    status: str
    error_code: str | None = None
    page_count: int | None = None
    byte_size: int | None = None
    # Fortschritt der laufenden Phase. Alle drei sind null, sobald die Quelle
    # einen Endstatus hat; `phase_gesamt` ist null, solange die Zahl nicht
    # feststeht. Die Oberflaeche zeigt dann keinen Balken.
    phase: str | None = None
    phase_fertig: int | None = None
    phase_gesamt: int | None = None
    created_at: str
    # Wird gebraucht, um ein abgebrochenes Einlesen zu erkennen.
    updated_at: str | None = None


class SignedUrl(BaseModel):
    url: str
    expires_in: int


#: Dieselbe Obergrenze wie die Pruefung in der Tabelle
#: (``check (length(btrim(filename)) between 1 and 300)``) und wie der
#: Zuschnitt beim Upload. Laufen die Zahlen auseinander, lehnt die Datenbank
#: ab, was die API durchgewunken hat -- und der Nutzer bekommt dafuer einen 500.
MAX_FILENAME_CHARS = 300


class SourceRename(BaseModel):
    # Laenge und Leerraum prueft der Handler, nicht Pydantic -- dieselbe
    # Begruendung wie bei `NotebookIn`: eine Fehlerform fuer die Oberflaeche.
    filename: str = Field(min_length=1)

    @property
    def gepruefter_name(self) -> str:
        """Trimmt zuerst, prueft danach -- in dieser Reihenfolge.

        Ein Name aus lauter Leerzeichen hat eine gueltige Rohlaenge und ist
        nach dem Trimmen leer. Wer nur die Rohlaenge prueft, laesst ihn durch
        und die Tabelle lehnt ihn mit ``23514`` ab: Die Ausnahme kommt dann von
        unten, wo sie niemand erwartet. Siehe F-38.
        """
        name = self.filename.strip()
        if not name:
            raise api_error(ErrorCode.FILENAME_EMPTY, status.HTTP_422_UNPROCESSABLE_ENTITY)
        if len(name) > MAX_FILENAME_CHARS:
            raise api_error(
                ErrorCode.FILENAME_TOO_LONG,
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                limit=MAX_FILENAME_CHARS,
            )
        return name


def _owned_notebook_id(notebook_id: str, user: CurrentUserDep, settings: Settings) -> str:
    """Prueft ueber RLS, ob das Notebook dem Nutzer gehoert."""
    client = user_client(settings, user.token)
    result = client.table("notebooks").select("id").eq("id", notebook_id).execute()
    if not result.data:
        raise not_found()
    return str(result.data[0]["id"])


async def _read_validated(upload: UploadFile, limit: int) -> bytes:
    """Liest die Datei mit harter Groessenobergrenze und prueft den Dateityp.

    Geprueft wird die Signatur der Bytes, nicht der vom Client gemeldete
    Content-Type - der ist frei waehlbar und damit wertlos als Zusicherung.
    """
    if upload.content_type not in (None, "application/pdf", "application/octet-stream"):
        raise api_error(ErrorCode.NOT_A_PDF, status.HTTP_415_UNSUPPORTED_MEDIA_TYPE)

    data = bytearray()
    while piece := await upload.read(CHUNK):
        data.extend(piece)
        if len(data) > limit:
            raise api_error(
                ErrorCode.FILE_TOO_LARGE,
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                limit_bytes=limit,
            )
    if not data:
        raise api_error(ErrorCode.EMPTY_FILE, status.HTTP_400_BAD_REQUEST)
    if not bytes(data[: len(PDF_MAGIC)]) == PDF_MAGIC:
        raise api_error(ErrorCode.NOT_A_PDF, status.HTTP_415_UNSUPPORTED_MEDIA_TYPE)
    return bytes(data)


def _vorhandene_dublette(
    settings: Settings, user: CurrentUserDep, notebook_id: str, inhalts_hash: str
) -> dict | None:
    """Sucht eine Quelle desselben Notizbuchs mit genau diesen Bytes.

    Gelesen wird ueber den **Nutzer-Client**: Welche Quellen sichtbar sind,
    entscheidet Row Level Security und keine if-Abfrage (ADR 0002). Dass das
    Notebook dem Nutzer gehoert, steht an dieser Stelle ohnehin schon fest.

    Diese Abfrage ist **nicht** die Durchsetzung der Sperre -- das ist der
    Unique-Index. Sie dient zwei Dingen: der Meldung, die den vorhandenen
    Dateinamen nennen kann, und dem Ersparnis, ein grosses PDF gar nicht erst
    in den Storage zu schieben. Wer sie fuer die Sperre selbst haelt, baut
    denselben Wettlauf wie in F-33: Bei einem Doppelklick laufen beide
    Anfragen durch die Pruefung, bevor eine von beiden geschrieben hat.
    """
    client = user_client(settings, user.token)
    result = (
        client.table("sources")
        .select("id, filename, status")
        .eq("notebook_id", notebook_id)
        .eq("content_hash", inhalts_hash)
        .limit(1)
        .execute()
    )
    return result.data[0] if result.data else None


def _dublette(vorhanden: dict | None) -> HTTPException:
    """409 mit dem Namen der Quelle, die schon da ist.

    Der Name gehoert in die Meldung. Ohne ihn liest der Nutzer "liegt bereits
    vor" und sucht eine zweite Zeile, die es gar nicht gibt -- unter zwanzig
    Quellen findet er die gemeinte nicht.

    Ist die vorhandene Quelle gescheitert, steht der naechste Schritt dabei:
    "Erneut verarbeiten" am vorhandenen Eintrag. Ein zweiter Upload waere der
    schlechtere Weg zum selben Ziel, weil die Datei im Storage ohnehin liegt.
    """
    if vorhanden is None:
        # Sollte nicht vorkommen: Der Index hat gerade angeschlagen, also gibt
        # es die Zeile. Nur wenn sie zwischen Konflikt und Nachlesen geloescht
        # wurde, steht hier nichts - dann lieber die magere Meldung als ein 500.
        return api_error(ErrorCode.DUPLICATE_SOURCE, status.HTTP_409_CONFLICT)

    name = str(vorhanden.get("filename") or "")
    text = MESSAGES[ErrorCode.DUPLICATE_SOURCE]
    if name:
        text = f"Dieses Dokument liegt in diesem Notizbuch bereits als „{name}“ vor."
    if vorhanden.get("status") == "failed":
        text += " Die vorhandene Quelle lässt sich dort erneut verarbeiten."
    return api_error(
        ErrorCode.DUPLICATE_SOURCE,
        status.HTTP_409_CONFLICT,
        message=text,
        existing_source_id=str(vorhanden["id"]),
    )


def _ist_dublettenkonflikt(exc: Exception) -> bool:
    """Trennt den Dublettenfall von jedem anderen Schreibfehler.

    Geprueft werden beide Wege, auf denen Postgres das meldet: der SQLSTATE
    ``23505`` und der Name des Index in der Meldung. Nur auf den Text zu
    schauen waere bruechig, nur auf den Code zu schauen zu grob -- ein zweiter
    Unique-Index auf `sources` (es gibt bereits einen auf `storage_path`) traegt
    denselben Code und meint etwas anderes.
    """
    code = getattr(exc, "code", None)
    text = str(exc)
    if code == UNIQUE_VERLETZT:
        return DUBLETTEN_INDEX in text or "content_hash" in text
    return UNIQUE_VERLETZT in text and DUBLETTEN_INDEX in text


async def _ingest_in_background(
    settings: Settings, source_id: str, notebook_id: str, storage_path: str
) -> None:
    """Laeuft nach der Antwort auf den Upload.

    Der Nutzer soll nicht auf das Einlesen warten - bei einem mehrseitigen PDF
    dauert das Erzeugen der Embeddings laenger als ein vertretbarer
    Request-Timeout. Der Fortschritt steht im Status der Quelle, den die
    Oberflaeche abfragt.

    Ist gerade kein Platz frei, wartet die Quelle auf ``pending``, und die
    Oberflaeche zeigt "In Warteschlange". Warum nicht alle zugleich laufen,
    steht in `app.rag.einlesegrenze`.

    Fehler duerfen hier nicht nach oben durchschlagen: Die HTTP-Antwort ist
    laengst raus. Der Fehlercode steht danach an der Quelle.
    """
    try:
        async with einleseplatz(source_id, settings.ingestion_concurrency):
            await run_in_threadpool(
                ingest_source,
                service=service_client(settings),
                settings=settings,
                source_id=source_id,
                notebook_id=notebook_id,
                storage_path=storage_path,
            )
    except IngestionError as exc:
        logger.info("Quelle %s abgewiesen: %s", source_id, exc.code)
    except Exception:
        logger.exception("Einlesen von %s unerwartet abgebrochen", source_id)


def _abgebrochene_freigeben(settings: Settings, zeilen: list[dict]) -> list[dict]:
    """Holt Quellen aus ``pending``/``processing``, deren Einlesen nie endete.

    Das Einlesen laeuft als Hintergrundaufgabe im selben Prozess. Stirbt der
    Prozess mittendrin - Neustart, Deployment, OOM -, bleibt die Quelle fuer
    immer in Arbeit. Es gibt niemanden mehr, der ihren Status setzen koennte:
    Die Aufgabe, die das tun wuerde, ist gerade gestorben. Die Oberflaeche
    zeigte dann endlos "wird verarbeitet", die Quelle war weder benutzbar noch
    wiederholbar.

    Bewusst hier, beim Lesen des Status, statt in einem Hintergrunddienst: Es
    braucht keinen zweiten Prozess, keinen Scheduler, und es wirkt genau dann,
    wenn jemand hinsieht. Der Preis ist, dass eine Quelle, die niemand abfragt,
    auch nicht befreit wird - was niemanden stoert.

    Ausgenommen ist, worum sich dieser Prozess gerade kuemmert (`in_obhut`).
    Hinter mehreren grossen Berichten wartet eine Quelle leicht laenger als
    die Frist, ohne dass etwas abgebrochen waere. Nach einem Neustart weiss der
    Prozess von keiner Quelle mehr, und die Frist gilt wieder fuer alle.

    Die Grenze darf trotzdem nicht zu knapp sein: Bei mehr als einem Prozess
    sieht der eine nicht, woran der andere arbeitet.
    ``INGESTION_TIMEOUT_SECONDS`` steht deshalb auf zehn Minuten, nicht auf
    zehn Sekunden.
    """
    grenze = settings.ingestion_timeout_seconds
    if grenze <= 0:
        return zeilen

    schwelle = datetime.now(UTC) - timedelta(seconds=grenze)
    haengend = [
        zeile
        for zeile in zeilen
        if zeile["status"] in ("pending", "processing")
        and not in_obhut(zeile["id"])
        and datetime.fromisoformat(zeile["updated_at"]) < schwelle
    ]
    if not haengend:
        return zeilen

    service = service_client(settings)
    for zeile in haengend:
        logger.warning(
            "Quelle %s haengt seit %s in %s - als abgebrochen markiert",
            zeile["id"],
            zeile["updated_at"],
            zeile["status"],
        )
        # Der Fortschritt muss mit weg.
        #
        # Beim geordneten Ende raeumt `ingest_source` ihn selbst auf. Hier
        # gab es kein geordnetes Ende: Wird der Prozess erschlagen -- etwa vom
        # OOM-Killer, nachdem `mem_limit` greift --, laeuft kein `except` mehr.
        # `phase` und Zaehler stehen dann noch auf dem letzten geschriebenen
        # Stand. Bliebe das so, traege eine gescheiterte Quelle fuer immer
        # einen Balken bei 60 Prozent mit sich herum.
        service.table("sources").update(
            {
                "status": "failed",
                "error_code": str(ErrorCode.INGESTION_INTERRUPTED),
                **FORTSCHRITT_LEER,
            }
        ).eq("id", zeile["id"]).execute()
        zeile["status"] = "failed"
        zeile["error_code"] = str(ErrorCode.INGESTION_INTERRUPTED)
        zeile.update(FORTSCHRITT_LEER)
    return zeilen


def _veraltete_freigeben(
    settings: Settings, client, notebook_id: str, zeilen: list[dict]
) -> list[dict]:
    """Holt fertige Quellen aus ``ready``, deren Chunks die Suche nicht erreicht.

    Nach einem Anbieterwechsel liegen die Vektoren einer Quelle in einem
    Vektorraum, den die aktuelle Konfiguration nicht mehr erzeugt. `match_chunks`
    filtert sie seit F-23 heraus -- die Quelle sieht fertig aus, traegt aber
    nichts mehr zur Antwort bei.

    Ohne diesen Schritt waere das eine Sackgasse: `reingest` nimmt nur Quellen
    im Status ``failed`` an, und die Oberflaeche zeigt den Knopf auch nur dort.
    Der Nutzer liest "bereit", bekommt keine Treffer und hat keine Handhabe.

    Dasselbe Vorgehen wie bei `_abgebrochene_freigeben`, und aus denselben
    Gruenden: beim Lesen des Status statt in einem Hintergrunddienst. Kein
    zweiter Prozess, kein Scheduler, und es wirkt genau dann, wenn jemand
    hinsieht.

    Gelesen wird ueber den **Nutzer**-Client, damit RLS entscheidet, welche
    Chunks sichtbar sind. Geschrieben wird mit dem Service-Client: Den Status
    einer Quelle darf ein Nutzer nicht selbst setzen (ADR 0002). Die
    Zugehoerigkeit steht zu diesem Zeitpunkt fest -- die Zeilen stammen aus
    einer Abfrage, die bereits unter RLS lief.
    """
    fertige = {zeile["id"] for zeile in zeilen if zeile["status"] == "ready"}
    if not fertige:
        return zeilen

    # Ein Aufruf je Liste, unabhaengig von der Zahl der Chunks: Die Funktion
    # liefert je betroffener Quelle eine Zeile, nicht je Chunk.
    try:
        ergebnis = client.rpc(
            "sources_mit_fremder_kennung",
            {
                "p_notebook_id": notebook_id,
                "p_embedding_model": embedding_kennung(settings),
            },
        ).execute()
    except Exception:
        # Die Liste ist wichtiger als diese Zusatzauskunft. Scheitert sie,
        # bleibt der bisherige Status stehen -- schlechter waere, die
        # Quellenliste deswegen gar nicht auszuliefern.
        logger.exception(
            "Kennung der Chunks von Notizbuch %s konnte nicht geprueft werden",
            notebook_id,
        )
        return zeilen

    veraltet = {str(z["source_id"]) for z in (ergebnis.data or [])} & fertige
    if not veraltet:
        return zeilen

    service = service_client(settings)
    for zeile in zeilen:
        if zeile["id"] not in veraltet:
            continue
        logger.warning(
            "Quelle %s wurde mit einem anderen Modell eingelesen - zum erneuten "
            "Verarbeiten freigegeben",
            zeile["id"],
        )
        service.table("sources").update(
            {"status": "failed", "error_code": str(ErrorCode.EMBEDDINGS_OUTDATED)}
        ).eq("id", zeile["id"]).execute()
        zeile["status"] = "failed"
        zeile["error_code"] = str(ErrorCode.EMBEDDINGS_OUTDATED)
    return zeilen


@router.get("/notebooks/{notebook_id}/sources", response_model=list[SourceOut])
def list_sources(notebook_id: str, user: CurrentUserDep, settings: SettingsDep) -> list[dict]:
    _owned_notebook_id(notebook_id, user, settings)
    client = user_client(settings, user.token)
    result = (
        client.table("sources")
        .select(FIELDS)
        .eq("notebook_id", notebook_id)
        .order("created_at")
        .execute()
    )
    zeilen = _abgebrochene_freigeben(settings, result.data or [])
    return _veraltete_freigeben(settings, client, notebook_id, zeilen)


@router.post(
    "/notebooks/{notebook_id}/sources",
    response_model=SourceOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_source(
    notebook_id: str,
    user: CurrentUserDep,
    settings: SettingsDep,
    background: BackgroundTasks,
    file: Annotated[UploadFile, File()],
) -> dict:
    _owned_notebook_id(notebook_id, user, settings)
    data = await _read_validated(file, settings.max_upload_bytes)

    # Byte-Gleichheit, nicht inhaltliche Aehnlichkeit. Zwei Exportlaeufe
    # desselben Berichts sind byteverschieden -- PDFs tragen einen
    # Erzeugungszeitstempel und eine /ID im Trailer. Gefangen wird damit
    # "dieselbe Datei noch einmal hochgeladen", und das ist der Fall, der
    # vorkommt: Doppelklick, oder ein zweites Mal aus dem Download-Ordner.
    inhalts_hash = hashlib.sha256(data).hexdigest()

    # Vor dem Storage, nicht danach: Ein Zehn-Megabyte-PDF soll gar nicht erst
    # hochgeladen werden, und es bleibt kein verwaistes Objekt zurueck, das
    # hinterher wieder entfernt werden muesste.
    vorhanden = _vorhandene_dublette(settings, user, notebook_id, inhalts_hash)
    if vorhanden is not None:
        raise _dublette(vorhanden)

    # Nach den Pruefungen: Was nicht angenommen wird, kostet auch nichts.
    service = service_client(settings)
    buchen(service, user.id, "upload", settings.max_uploads_per_day)

    source_id = str(uuid.uuid4())
    # Der erste Pfadbestandteil traegt die Zugriffspruefung im Storage.
    storage_path = f"{user.id}/{notebook_id}/{source_id}.pdf"

    try:
        service.storage.from_(settings.supabase_storage_bucket).upload(
            storage_path, data, {"content-type": "application/pdf"}
        )
    except Exception:
        logger.exception("Upload in den Storage fehlgeschlagen")
        raise api_error(ErrorCode.UPLOAD_FAILED, status.HTTP_502_BAD_GATEWAY) from None

    try:
        result = (
            service.table("sources")
            .insert(
                {
                    "id": source_id,
                    "notebook_id": notebook_id,
                    "filename": (file.filename or "dokument.pdf")[:MAX_FILENAME_CHARS],
                    "storage_path": storage_path,
                    "content_hash": inhalts_hash,
                    "byte_size": len(data),
                    "status": "pending",
                }
            )
            .execute()
        )
    except Exception as exc:
        # Verwaiste Datei im Storage aufraeumen, damit kein ungeprueftes
        # Objekt ohne zugehoerigen Datensatz liegen bleibt.
        service.storage.from_(settings.supabase_storage_bucket).remove([storage_path])

        # Hier, und nicht in der Vorabpruefung, wird die Dublettensperre
        # tatsaechlich durchgesetzt. Der Hauptfall ist der Doppelklick, und
        # dabei laufen beide Anfragen durch jede Vorabpruefung hindurch, bevor
        # eine von ihnen geschrieben hat -- derselbe Wettlauf wie in F-33. Der
        # Verlierer landet hier, seine Datei ist gerade entfernt worden, und er
        # bekommt dieselbe Antwort wie bei der Vorabpruefung.
        if _ist_dublettenkonflikt(exc):
            logger.info(
                "Dublette in Notizbuch %s abgewiesen (Wettlauf): %s",
                notebook_id,
                inhalts_hash[:12],
            )
            raise _dublette(
                _vorhandene_dublette(settings, user, notebook_id, inhalts_hash)
            ) from None

        logger.exception("Quelle konnte nicht angelegt werden")
        raise api_error(ErrorCode.UPLOAD_FAILED, status.HTTP_502_BAD_GATEWAY) from None

    background.add_task(_ingest_in_background, settings, source_id, notebook_id, storage_path)

    created = result.data[0]
    return {k: created.get(k) for k in SourceOut.model_fields}


@router.get("/sources/{source_id}", response_model=SourceOut)
def get_source(source_id: str, user: CurrentUserDep, settings: SettingsDep) -> dict:
    client = user_client(settings, user.token)
    result = client.table("sources").select(FIELDS).eq("id", source_id).execute()
    if not result.data:
        raise not_found()
    # Auch hier, nicht nur in der Liste: Die Oberflaeche fragt beim Warten auf
    # das Einlesen genau diesen Endpunkt ab. Haette nur die Liste die Freigabe,
    # liefe das Polling ins Leere.
    return _abgebrochene_freigeben(settings, result.data)[0]


@router.post("/sources/{source_id}/reingest", response_model=SourceOut)
def reingest_source(
    source_id: str,
    user: CurrentUserDep,
    settings: SettingsDep,
    background: BackgroundTasks,
) -> dict:
    """Liest eine gescheiterte Quelle erneut ein.

    Die Datei liegt bereits im Storage - ein erneuter Upload waere unnoetig und
    wuerde dem Nutzer eine Datei abverlangen, die er vielleicht gar nicht mehr
    hat. Das Einlesen raeumt die Chunks der Quelle zuvor weg, Dubletten
    entstehen also nicht.

    Nur aus ``failed`` heraus. Waere es aus ``processing`` erlaubt, liefen zwei
    Einlesevorgaenge auf derselben Quelle - und der langsamere ueberschriebe
    das Ergebnis des schnelleren.

    Die Zugehoerigkeit entscheidet RLS ueber den Nutzer-Client: Die erste
    Abfrage liefert fuer eine fremde Quelle keine Zeile.
    """
    client = user_client(settings, user.token)
    result = (
        client.table("sources")
        .select("id, notebook_id, storage_path, status, error_code")
        .eq("id", source_id)
        .execute()
    )
    if not result.data:
        raise not_found()
    quelle = result.data[0]

    if quelle["status"] != "failed":
        raise api_error(ErrorCode.NOT_RETRYABLE, status.HTTP_409_CONFLICT)

    # Gescheitert ist nicht gleich wiederholbar.
    #
    # Ein Dokument mit 318 Seiten hat beim zweiten Versuch immer noch 318
    # Seiten. Frueher lief der Versuch trotzdem los und endete nach derselben
    # Arbeit mit demselben Code. Die Oberflaeche bietet den Knopf jetzt gar
    # nicht mehr an -- aber die Oberflaeche ist nicht die Grenze, deshalb
    # steht die Entscheidung hier.
    if quelle.get("error_code") in {c.value for c in DAUERHAFTE_FEHLER}:
        raise api_error(ErrorCode.RETRY_POINTLESS, status.HTTP_409_CONFLICT)

    service = service_client(settings)
    buchen(service, user.id, "upload", settings.max_uploads_per_day)
    service.table("sources").update({"status": "pending", "error_code": None}).eq(
        "id", source_id
    ).execute()

    background.add_task(
        _ingest_in_background,
        settings,
        source_id,
        str(quelle["notebook_id"]),
        quelle["storage_path"],
    )

    frisch = client.table("sources").select(FIELDS).eq("id", source_id).execute()
    return frisch.data[0]


@router.patch("/sources/{source_id}", response_model=SourceOut)
def rename_source(
    source_id: str,
    daten: SourceRename,
    user: CurrentUserDep,
    settings: SettingsDep,
) -> dict:
    """Benennt eine Quelle um.

    Geaendert wird allein der angezeigte Name. Der Pfad im Storage enthaelt ihn
    nicht (er besteht aus Nutzer-, Notizbuch- und Quellen-UUID), es bricht also
    nichts und es wird nichts verschoben.

    Bestehende Zitate behalten ihren mitgeschriebenen Dateinamen -- bewusst,
    siehe die Migration zum Zitat-Schnappschuss: Ein Zitat ist ein historischer
    Beleg und kein Zeiger auf den jeweils aktuellen Stand. Eine alte Antwort
    nennt die Quelle also weiter so, wie sie damals hiess.

    Die Zugehoerigkeit entscheidet RLS ueber den Nutzer-Client; geschrieben wird
    danach mit dem Service-Client, weil es auf `sources` keine Schreib-Policy
    gibt (ADR 0002).
    """
    client = user_client(settings, user.token)
    vorhanden = client.table("sources").select("id").eq("id", source_id).execute()
    if not vorhanden.data:
        raise not_found()

    service = service_client(settings)
    service.table("sources").update({"filename": daten.gepruefter_name}).eq(
        "id", source_id
    ).execute()

    frisch = client.table("sources").select(FIELDS).eq("id", source_id).execute()
    return frisch.data[0]


@router.delete("/sources/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_source(source_id: str, user: CurrentUserDep, settings: SettingsDep) -> None:
    """Entfernt eine Quelle samt Datei.

    Was dabei mitgeht und was bleibt, entscheidet das Schema und nicht dieser
    Handler: `chunks.source_id` haengt an `on delete cascade`, die Textstellen
    verschwinden also und fliessen in keine Antwort mehr ein.
    `citations.source_id` dagegen steht auf `on delete set null`, und das Zitat
    traegt Dateiname, Seite und Rechtecke selbst -- der bisherige Verlauf
    bleibt deshalb lesbar. Genau das sagt der Bestaetigungsdialog zu.

    Erst die Datei, dann die Zeile. Andersherum waere die Zeile weg und die
    Datei bliebe liegen, falls der zweite Schritt scheitert: geloeschte Daten,
    die nicht geloescht sind, und niemand kaeme mehr an sie heran, um es
    nachzuholen. In dieser Reihenfolge ist ein Abbruch dazwischen folgenlos
    wiederholbar -- das Entfernen eines nicht mehr vorhandenen Objekts meldet
    keinen Fehler.
    """
    client = user_client(settings, user.token)
    result = client.table("sources").select("storage_path").eq("id", source_id).execute()
    if not result.data:
        raise not_found()

    service = service_client(settings)
    try:
        service.storage.from_(settings.supabase_storage_bucket).remove(
            [result.data[0]["storage_path"]]
        )
    except Exception:
        logger.exception("Datei der Quelle %s konnte nicht entfernt werden", source_id)
        raise api_error(ErrorCode.DELETE_FAILED, status.HTTP_502_BAD_GATEWAY) from None

    service.table("sources").delete().eq("id", source_id).execute()


@router.get("/sources/{source_id}/file", response_model=SignedUrl)
def source_file_url(
    source_id: str,
    user: CurrentUserDep,
    settings: SettingsDep,
    download: bool = False,
) -> dict:
    """Kurzlebige Signed URL auf das PDF.

    Bewusst mit dem Nutzer-Client erzeugt: so entscheidet zusaetzlich die
    Storage-Policy, ob die Datei ausgeliefert werden darf. Haette die
    Zeilenpruefung oben eine Luecke, griffe hier noch die zweite Schicht.

    Mit `download=true` traegt die URL ein `Content-Disposition` mit dem
    Dateinamen. Ohne das laedt der Browser die Datei nicht herunter, sondern
    zeigt sie an: Das `download`-Attribut eines Links wird bei fremder Herkunft
    ignoriert, und die Signed URL zeigt auf Supabase, nicht auf diese Anwendung.
    """
    client = user_client(settings, user.token)
    result = (
        client.table("sources").select("storage_path, filename").eq("id", source_id).execute()
    )
    if not result.data:
        raise not_found()

    path = result.data[0]["storage_path"]
    optionen: URLOptions = {"download": result.data[0]["filename"]} if download else {}
    try:
        signed = client.storage.from_(settings.supabase_storage_bucket).create_signed_url(
            path, settings.signed_url_ttl_seconds, optionen
        )
    except Exception:
        logger.exception("Signed URL konnte nicht erzeugt werden")
        raise not_found() from None

    url = signed.get("signedURL") or signed.get("signedUrl")
    if not url:
        raise not_found()
    return {"url": url, "expires_in": settings.signed_url_ttl_seconds}
