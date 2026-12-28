"""Mechanik der Evaluation zu E-21.

Hier liegt nur, was sich ohne Datenbank und ohne Modell pruefen laesst: der Bau
der Suchanfragen, die Zusammenfuehrung zweier Trefferlisten und die Bewertung
einer Antwort. Die Evaluation selbst steht in
``tests/integration/test_eval_e21.py``.

Warum getrennt: Die Bewertung entscheidet, welche Zahl am Ende in der Tabelle
steht. Haette sie einen Fehler, waere die ganze Messung still falsch - genau der
Fall aus F-09. Sie bekommt deshalb eigene Tests (``tests/test_e21_mechanik.py``),
die bei jedem Lauf mitlaufen, nicht nur bei der Evaluation.
"""
