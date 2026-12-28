/**
 * Luecken von jsdom schliessen, die unsere Komponenten im Browser nicht haben.
 *
 * Hier gehoert nur hinein, was jsdom schlicht *fehlt*. Verhalten der
 * Anwendung wird hier nicht ersetzt -- ein Double fuer eigenen Code gehoert in
 * den Test, der ihn braucht, sonst verschiebt sich die Aussagekraft aller
 * Tests an eine Stelle, die niemand liest.
 */

/*
 * jsdom kennt `Element.prototype.scrollTo` nicht.
 *
 * Die Notizbuchseite scrollt neue Wortmeldungen ans untere Ende. Im Test warf
 * das "bereich.scrollTo is not a function" -- und zwar als unbehandelte
 * Ausnahme *nach* dem jeweiligen Test, also nicht als Fehlschlag einer
 * Zusicherung, sondern als 15 Fehler neben 94 gruenen Tests. Der Lauf war
 * dadurch rot, ohne dass ein einziger Test rot war.
 *
 * Kein Zurechtbiegen der Anwendung fuer den Test: Im Browser gibt es die
 * Methode, der Code ist richtig. Gefehlt hat sie nur der Testumgebung.
 */
if (typeof Element !== 'undefined' && !Element.prototype.scrollTo) {
  Element.prototype.scrollTo = function scrollTo(): void {
    // Absichtlich wirkungslos: Was gescrollt wurde, sichert kein Test zu.
    // Sichtbares Scrollen gehoert, wenn ueberhaupt, in einen Browsertest.
  };
}
