import { defineConfig, devices } from '@playwright/test';

import { umgebung } from './e2e/umgebung';

/**
 * Zwei Server, weil die Anwendung aus zwei Teilen besteht: Angular liefert die
 * Oberflaeche, FastAPI die API. Der Dev-Server leitet /api an das Backend
 * weiter (proxy.conf.json), damit im Browser alles von einem Ursprung kommt.
 *
 * Das Backend braucht eine laufende lokale Supabase-Instanz. Fehlt sie,
 * scheitert es beim Start - nicht erst mitten im Test mit einem
 * Verbindungsfehler.
 *
 * Das Chatmodell wird dabei ersetzt. `.env` wird zwar eingelesen, aber
 * LLM_PROVIDER danach ueberschrieben: Steht dort `openai`, rief sonst jeder
 * Browserlauf die kostenpflichtige API - und die Tests pruefen Antworttexte,
 * die ein echtes Modell umformuliert. Beides ist unerwuenscht, siehe
 * AGENTS.md. Wer einen Echtlauf will, setzt PLAYWRIGHT_LLM_PROVIDER.
 *
 * **Gegen den Container statt gegen den Dev-Server:** `PLAYWRIGHT_BASE_URL`
 * setzen. Dann startet Playwright gar keinen Server, sondern testet, was unter
 * dieser Adresse laeuft -- also das Bundle aus dem Image, nicht das von
 * `ng serve`. Beides zugleich zu starten waere falsch: Die Ports kollidierten,
 * und welches Bundle der Browser saehe, haengt davon ab, wer zuerst da war.
 * Siehe den Deploy-Abschnitt im README.
 */
/**
 * Gesetzt, wenn gegen eine schon laufende Anwendung getestet wird.
 *
 * Gelesen ueber `umgebung()` und nicht ueber `process.env`, weil
 * `global-setup.ts` es genauso liest. Nur aus `process.env` gelesen, stuende
 * ein Wert, der allein in der `.env` steht, hier nicht zur Verfuegung: Dann
 * startete Playwright seine eigenen Server und testete Port 4200, waehrend die
 * Anbieterpruefung eine ganz andere Instanz befragte. Eine Adresse, zwei
 * Lesearten -- das ist die Sorte Abweichung, die man erst im Fehlerfall
 * bemerkt.
 *
 * Ein leerer Wert wird zu `undefined` normalisiert, weil die beiden
 * Entscheidungen darunter verschieden pruefen: `webServer` auf Wahrheit, also
 * startete es bei `''` die eigenen Server, waehrend `baseURL` ueber `??` nur
 * auf `null`/`undefined` zurueckfaellt und damit den leeren String behielte.
 * Ein `page.goto('/')` scheitert dann mit "Cannot navigate to invalid URL" --
 * nachgestellt mit `PLAYWRIGHT_BASE_URL=`.
 */
const fremdeAdresse = umgebung()['PLAYWRIGHT_BASE_URL']?.trim() || undefined;

export default defineConfig({
  testDir: './e2e',
  // Die Endung trennt die beiden Laeufer. Playwright nimmt `.spec.ts`, der
  // Unit-Lauf `.test.ts` -- siehe `include` im Test-Target von `angular.json`.
  // Ohne diese Zeile greift Playwright auch nach `.test.ts` (seine
  // Voreinstellung ist `**/*.@(spec|test).?(c|m)[jt]s?(x)`) und scheitert beim
  // Laden an `describe` aus Vitest. Nachgestellt, bevor diese Zeile entstand.
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: fremdeAdresse ?? 'http://127.0.0.1:4200',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Kein eigener Server, wenn die Anwendung schon laeuft.
  webServer: fremdeAdresse
    ? undefined
    : [
        {
          command:
            'bash -c "set -a; source ../.env; set +a; ' +
            'export LLM_PROVIDER=\\"${PLAYWRIGHT_LLM_PROVIDER:-fake}\\"; cd ../backend && ' +
            '../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"',
          url: 'http://127.0.0.1:8000/api/health',
          // Bewusst auch lokal `false`, anders als beim Frontend darunter.
          //
          // Mit `reuseExistingServer` uebernimmt Playwright ein Backend, das schon
          // auf 8000 laeuft -- samt dessen Anbieter. Das `LLM_PROVIDER=fake` in der
          // Zeile darueber greift dann nicht, weil die Zeile gar nicht ausgefuehrt
          // wird. Genau so ist es am 27.12. passiert: Ein fremder Prozess mit
          // `LLM_PROVIDER=openai` aus der `.env` stand auf 8000, und der Browserlauf
          // stellte seine Fragen an das echte, kostenpflichtige Modell. Sichtbar
          // wurde es nur daran, dass zwei Zusicherungen auf Antworttext umkippten
          // -- das Modell hatte umformuliert. Waere der Text zufaellig
          // durchgegangen, haette niemand etwas gemerkt.
          //
          // Jetzt bricht Playwright mit "port 8000 is used" ab, statt still gegen
          // ein unbekanntes Backend zu testen. Ein abgebrochener Lauf ist billiger
          // als ein gruener, der nichts beweist und nebenbei abgerechnet wird.
          // Siehe AGENTS.md ("Kein automatisierter Test ruft eine kostenpflichtige
          // API auf") und E-20.
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          command: 'npm start -- --port 4200 --host 127.0.0.1',
          url: 'http://127.0.0.1:4200',
          reuseExistingServer: !process.env['CI'],
          timeout: 180_000,
        },
      ],
});
