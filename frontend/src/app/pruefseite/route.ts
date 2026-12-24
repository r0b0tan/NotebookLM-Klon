import type { Routes } from '@angular/router';

/**
 * Die Route der Pruefseite - nur im Entwicklungsbuild.
 *
 * Die Pruefseite ist die Gegenprobe zur Zitat-Navigation: Sie zeigt
 * vorbereitete Fundstellen auf vorbereiteten PDFs und macht die Markierung
 * messbar. Zur Anwendung gehoert sie nicht, und in einem oeffentlich
 * erreichbaren Build hat sie nichts verloren - sie braucht keine Anmeldung und
 * braeuchte dafuer ihre Testdokumente im Bundle.
 *
 * Deshalb steht sie in einer eigenen Datei: Im Produktionsbuild ersetzt
 * `fileReplacements` sie durch `route.prod.ts`, die eine leere Liste liefert.
 * Damit verschwindet auch der dynamische Import - und ohne Import baut Angular
 * das Bundle der Seite gar nicht erst.
 */
export const pruefseiteRoute: Routes = [
  {
    path: 'pruefseite',
    loadComponent: () => import('./pruefseite').then((m) => m.Pruefseite),
  },
];
