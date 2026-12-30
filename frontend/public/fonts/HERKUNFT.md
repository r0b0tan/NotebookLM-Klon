# Manrope

Variable Schrift, Schnitte 400 bis 800. Eingebunden in `src/styles.css`.

- Bezogen am 2026-12-29 von Google Fonts (Fassung v23), Subsets `latin` und
  `latin-ext`.
- Lizenz: SIL Open Font License 1.1, Wortlaut in [OFL.txt](OFL.txt).
- Projekt: https://github.com/googlefonts/manrope

**Warum lokal und nicht ueber `@import` von fonts.googleapis.com:** Die
Browsertests laufen auch in der CI. Eine Schrift aus einem fremden Netz macht
jeden Lauf von dessen Erreichbarkeit abhaengig, und ein Fehlschlag saehe aus
wie ein Gestaltungsfehler. Ausserdem laedt die Seite dann keine Drittadresse
mehr.

**Warum die variable Fassung:** Die Referenz braucht fuenf Schnitte. Als
Einzelschnitte waeren das zehn Dateien fuer `latin` und `latin-ext`; die
variable Fassung sind zwei, zusammen rund 39 kB.
