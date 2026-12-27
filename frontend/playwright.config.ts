import { defineConfig, devices } from '@playwright/test';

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
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: 'http://127.0.0.1:4200',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command:
        'bash -c "set -a; source ../.env; set +a; ' +
        'export LLM_PROVIDER=\\"${PLAYWRIGHT_LLM_PROVIDER:-fake}\\"; cd ../backend && ' +
        '../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"',
      url: 'http://127.0.0.1:8000/api/health',
      reuseExistingServer: !process.env['CI'],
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
