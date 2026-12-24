import { noetig, umgebung } from './umgebung';

/**
 * Die Konten, mit denen die Browsertests arbeiten.
 *
 * Dieselben, die `backend/scripts/pruefkonten.py` anlegt - und dieselben, die
 * die Pruefenden bekommen. Was hier getestet wird, ist damit genau der Weg,
 * den auch ein Mensch geht.
 *
 * Die Passwoerter stehen nicht hier. Sie landeten sonst im Repository und
 * damit spaeter auf einer oeffentlich erreichbaren Instanz. Gesetzt werden sie
 * in der `.env`, aus derselben Quelle wie beim Anlegen der Konten - sonst
 * legt der Setup das eine Passwort an und der Test meldet sich mit einem
 * anderen an.
 */
const werte = umgebung();

const zweck =
  'Es ist das Passwort des Pruefkontos und wird sowohl zum Anlegen als auch ' +
  'zum Anmelden gebraucht.';

export const KONTEN = {
  eins: {
    email: 'pruefer1@example.test',
    passwort: noetig(werte, 'PRUEFER1_PASSWORT', zweck),
  },
  zwei: {
    email: 'pruefer2@example.test',
    passwort: noetig(werte, 'PRUEFER2_PASSWORT', zweck),
  },
} as const;
