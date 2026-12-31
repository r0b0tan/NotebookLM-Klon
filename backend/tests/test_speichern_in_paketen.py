"""Textstellen werden in Paketen gespeichert, nicht in einem einzigen Insert.

Am ersten Tag in Produktion scheiterte ein Bericht mit 355 Seiten: gelesen,
eingebettet, und dann brach die Datenbank den einen grossen Insert nach acht
Sekunden ab (`57014`). Siehe F-62.

Geprueft wird das Verhalten gegen eine nachgebaute Datenbank, die einen zu
grossen Insert genauso ablehnt:

* Ein grosses Dokument wird **vollstaendig** gespeichert.
* Scheitert ein Paket, bleibt **nichts** von der Quelle liegen. Vorher galt das
  von selbst, weil es nur einen Insert gab.
* Der Balken zaehlt, was wirklich gespeichert ist.
"""

from __future__ import annotations

import pytest
from postgrest.exceptions import APIError

from app.errors import ErrorCode
from app.pdf.chunking import Chunk
from app.pdf.extract import Rect
from app.rag import ingest as ingest_modul
from app.rag.ingest import IngestionError

#: So viele Textstellen hat der Bericht, an dem es gescheitert ist.
GROSS = 3281

#: Ab hier lehnt das Double einen Insert ab. Die echte Grenze ist eine Zeit und
#: keine Zeilenzahl; in Produktion lag sie irgendwo unter 3281. Die Zahl hier ist
#: gewaehlt, damit ein deutlich zu grosses Paket auffaellt.
ZU_GROSS = 500


# --- Doubles ------------------------------------------------------------


def _zeitlimit() -> APIError:
    return APIError(
        {"code": "57014", "message": "canceling statement due to statement timeout"}
    )


class Abfrage:
    """Ein Aufruf auf einer Tabelle. Wirkt erst bei `execute()`, wie das Original."""

    def __init__(self, db: DatenbankDouble, tabelle: str) -> None:
        self._db = db
        self._tabelle = tabelle
        self._art = ""
        self._nutzlast: object = None
        self._filter: dict[str, object] = {}

    def insert(self, zeilen: list[dict]):
        self._art, self._nutzlast = "insert", zeilen
        return self

    def update(self, werte: dict):
        self._art, self._nutzlast = "update", werte
        return self

    def delete(self):
        self._art = "delete"
        return self

    def eq(self, spalte: str, wert: object):
        self._filter[spalte] = wert
        return self

    def execute(self):
        self._db.ausfuehren(self._tabelle, self._art, self._nutzlast, self._filter)
        return self


class DatenbankDouble:
    """Haelt Chunks und den Stand der Quelle, mit den Regeln der echten Datenbank.

    Ein Insert gilt ganz oder gar nicht, `(source_id, chunk_index)` ist
    eindeutig, und zu grosse Inserts scheitern am Zeitlimit.
    """

    def __init__(self) -> None:
        self.chunks: list[dict] = []
        self.quelle: dict[str, object] = {}
        #: Je Schreibvorgang auf `sources`: (Nutzlast, gespeicherte Chunks).
        self.verlauf: list[tuple[dict, int]] = []
        self.inserts = 0
        self.scheitert_bei_insert: int | None = None
        self.loeschen_scheitert_ab: int | None = None
        self._loeschungen = 0

    def table(self, name: str) -> Abfrage:
        return Abfrage(self, name)

    def ausfuehren(self, tabelle, art, nutzlast, bedingung) -> None:
        if tabelle == "sources":
            assert art == "update", art
            self.quelle.update(nutzlast)
            self.verlauf.append((dict(nutzlast), len(self.chunks)))
            return
        assert tabelle == "chunks", tabelle
        if art == "insert":
            self._einfuegen(nutzlast)
        elif art == "delete":
            self._loeschen(bedingung)
        else:
            raise AssertionError(f"unerwartet auf chunks: {art}")

    def _einfuegen(self, zeilen: list[dict]) -> None:
        self.inserts += 1
        if len(zeilen) > ZU_GROSS or self.inserts == self.scheitert_bei_insert:
            raise _zeitlimit()
        vorhanden = {(z["source_id"], z["chunk_index"]) for z in self.chunks}
        neu = [(z["source_id"], z["chunk_index"]) for z in zeilen]
        if len(set(neu)) != len(neu) or vorhanden & set(neu):
            raise APIError({"code": "23505", "message": "duplicate key"})
        self.chunks.extend(zeilen)

    def _loeschen(self, bedingung: dict) -> None:
        assert bedingung, "Ein Loeschen ohne Bedingung traefe alle Quellen"
        self._loeschungen += 1
        if (
            self.loeschen_scheitert_ab is not None
            and self._loeschungen >= self.loeschen_scheitert_ab
        ):
            raise _zeitlimit()
        self.chunks = [
            z for z in self.chunks if any(z[s] != w for s, w in bedingung.items())
        ]

    def indizes(self, source_id: str) -> list[int]:
        return [z["chunk_index"] for z in self.chunks if z["source_id"] == source_id]


class ModellDouble:
    def embed_documents(self, texte: list[str]) -> list[list[float]]:
        return [[0.1, 0.2, 0.3] for _ in texte]


class EinstellungenDouble:
    max_pages_per_pdf = 9999
    supabase_storage_bucket = "sources"
    chunk_max_chars = 600
    chunk_overlap_chars = 100
    embedding_dimensions = 3


def _einlesen(monkeypatch, db: DatenbankDouble, anzahl: int, source_id: str = "s1"):
    """Der ganze Weg ab `ingest_source`; nur Datei, PDF und Modell sind ersetzt."""
    chunks = [
        Chunk(
            page_number=i // 10 + 1,
            chunk_index=i,
            content=f"Textstelle {i}",
            char_start=0,
            char_end=12,
            rects=(Rect(0.1, 0.1, 0.5, 0.02),),
        )
        for i in range(anzahl)
    ]
    monkeypatch.setattr(ingest_modul, "_download", lambda *_a, **_k: b"egal")
    monkeypatch.setattr(ingest_modul, "_seitenzahl", lambda _d: 355)
    monkeypatch.setattr(ingest_modul, "_extract", lambda *_a, **_k: [object()] * 355)
    monkeypatch.setattr(ingest_modul, "chunk_document", lambda *_a, **_k: chunks)
    monkeypatch.setattr(ingest_modul, "get_embeddings", lambda _s: ModellDouble())
    monkeypatch.setattr(ingest_modul, "embedding_kennung", lambda _s: "double:3")
    return ingest_modul.ingest_source(
        service=db,
        settings=EinstellungenDouble(),
        source_id=source_id,
        notebook_id="n1",
        storage_path="pfad.pdf",
    )


# --- das Double selbst --------------------------------------------------


def test_das_double_lehnt_einen_zu_grossen_insert_ganz_ab():
    """Sonst waere der Test darunter auch mit einem einzigen Insert gruen."""
    db = DatenbankDouble()
    zeilen = [{"source_id": "s1", "chunk_index": i} for i in range(ZU_GROSS + 1)]

    with pytest.raises(APIError) as abbruch:
        db.table("chunks").insert(zeilen).execute()
    assert abbruch.value.code == "57014"
    assert db.chunks == []

    db.table("chunks").insert(zeilen[:ZU_GROSS]).execute()
    assert len(db.chunks) == ZU_GROSS


def test_das_double_loescht_nur_die_genannte_quelle():
    db = DatenbankDouble()
    db.table("chunks").insert(
        [{"source_id": s, "chunk_index": 0} for s in ("s1", "s2")]
    ).execute()
    db.table("chunks").delete().eq("source_id", "s1").execute()
    assert [z["source_id"] for z in db.chunks] == ["s2"]


# --- vollstaendig speichern ---------------------------------------------


@pytest.mark.parametrize("anzahl", [1, 99, 100, 101, GROSS])
def test_alle_textstellen_werden_gespeichert(monkeypatch, anzahl):
    """Der Fehler aus der Produktion, dazu die Raender um eine Paketgrenze."""
    db = DatenbankDouble()
    ergebnis = _einlesen(monkeypatch, db, anzahl)

    assert db.indizes("s1") == list(range(anzahl))
    assert ergebnis.chunk_count == anzahl
    assert db.quelle["status"] == "ready"


def test_ein_grosses_dokument_braucht_nicht_einen_aufruf_je_textstelle(monkeypatch):
    """Grenze nach unten: Einzeln gespeichert waeren es 3281 Fahrten."""
    db = DatenbankDouble()
    _einlesen(monkeypatch, db, GROSS)
    assert db.inserts <= 50, f"{db.inserts} Inserts fuer {GROSS} Textstellen"


# --- ganz oder gar nicht ------------------------------------------------


@pytest.mark.parametrize("paket", [1, 2, 20])
def test_scheitert_ein_paket_bleibt_nichts_liegen(monkeypatch, paket):
    db = DatenbankDouble()
    _einlesen(monkeypatch, db, 5, source_id="andere")
    db.inserts = 0
    db.scheitert_bei_insert = paket

    with pytest.raises(IngestionError) as abbruch:
        _einlesen(monkeypatch, db, GROSS)

    assert db.inserts == paket, "Nach dem Fehler darf kein weiteres Paket folgen"
    assert abbruch.value.code is ErrorCode.INGESTION_FAILED
    assert db.indizes("s1") == []
    assert db.indizes("andere") == [0, 1, 2, 3, 4], "Fremde Quellen bleiben unberuehrt"
    assert db.quelle["status"] == "failed"
    assert db.quelle["phase"] is None


def test_scheitert_auch_das_aufraeumen_steht_der_endstatus_trotzdem(monkeypatch, caplog):
    """Sonst hinge die Quelle auf "wird verarbeitet" -- und im Log stuende der
    Folgefehler statt der Ursache."""
    db = DatenbankDouble()
    db.scheitert_bei_insert = 3
    db.loeschen_scheitert_ab = 2  # das erste Loeschen gehoert zum normalen Ablauf

    with pytest.raises(IngestionError) as abbruch:
        _einlesen(monkeypatch, db, GROSS)

    assert abbruch.value.code is ErrorCode.INGESTION_FAILED
    assert db.quelle["status"] == "failed"
    assert len(db.indizes("s1")) == 200, "Vorbedingung: Es muss etwas liegen geblieben sein"
    assert "aufgeraeumt" in caplog.text
    assert "Einlesen von s1 fehlgeschlagen" in caplog.text


def test_wiederholen_nach_einem_fehlschlag_speichert_alles(monkeypatch):
    """Auch dann, wenn vom ersten Versuch noch Pakete liegen."""
    db = DatenbankDouble()
    db.scheitert_bei_insert = 3
    db.loeschen_scheitert_ab = 2
    with pytest.raises(IngestionError):
        _einlesen(monkeypatch, db, GROSS)

    db.loeschen_scheitert_ab = None
    _einlesen(monkeypatch, db, GROSS)
    assert db.indizes("s1") == list(range(GROSS))
    assert db.quelle["status"] == "ready"


# --- der Balken ---------------------------------------------------------


def test_der_balken_zaehlt_was_wirklich_gespeichert_ist(monkeypatch):
    db = DatenbankDouble()
    _einlesen(monkeypatch, db, GROSS)

    beginn = next(i for i, (s, _) in enumerate(db.verlauf) if s.get("phase") == "speichern")
    assert db.verlauf[beginn][0]["phase_gesamt"] == GROSS, "Ohne Nenner kein Balken"

    # Der letzte Eintrag ist der Endstatus, der die Spalten wieder leert.
    staende = [(s["phase_fertig"], da) for s, da in db.verlauf[beginn:-1]]
    assert all(fertig == da for fertig, da in staende), staende
    assert [f for f, _ in staende] == sorted({f for f, _ in staende})
    assert staende[0][0] == 0
    assert staende[-1][0] == GROSS
    assert len(staende) >= 10, f"Nur {len(staende)} Meldungen, das ist kein Balken"
