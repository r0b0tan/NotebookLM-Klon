import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { Auth } from '../core/auth';
import { Banner } from '../core/banner';

/** Anmeldung. Keine Registrierung - die Pruefkonten werden angelegt (E-17).
 *
 * Die Felder werden hier geprueft und nicht ueber `required` dem Browser
 * ueberlassen: Die Referenz zeigt eigene Meldungen unter dem Feld, und die
 * eingebaute Blase des Browsers laesst sich weder gestalten noch vorlesen wie
 * ein `.field__error`. Deshalb traegt das Formular auch kein `novalidate` --
 * es gibt schlicht keine Browserregel mehr, die greifen koennte.
 */
@Component({
  selector: 'app-anmeldung',
  imports: [FormsModule, Banner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './anmeldung.html',
})
export class Anmeldung {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly emailFeld = viewChild<ElementRef<HTMLInputElement>>('emailFeld');
  private readonly passwortFeld = viewChild<ElementRef<HTMLInputElement>>('passwortFeld');

  protected email = '';
  protected passwort = '';
  protected readonly fehler = signal<string | null>(null);
  protected readonly laeuft = signal(false);
  protected readonly sichtbar = signal(false);
  protected readonly emailLeer = signal(false);
  protected readonly passwortLeer = signal(false);

  protected async absenden(): Promise<void> {
    this.fehler.set(null);

    // Erst beide Felder bewerten, dann in das erste leere springen -- so wie
    // die Referenz es tut. Wer nur bis zum ersten Fehler prueft, laesst den
    // Nutzer zweimal absenden, um beide Meldungen zu sehen.
    this.emailLeer.set(!this.email.trim());
    this.passwortLeer.set(!this.passwort.trim());
    if (this.emailLeer() || this.passwortLeer()) {
      const ziel = this.emailLeer() ? this.emailFeld() : this.passwortFeld();
      ziel?.nativeElement.focus();
      return;
    }

    this.laeuft.set(true);
    try {
      await this.auth.anmelden(this.email.trim(), this.passwort);
    } catch (fehler) {
      this.fehler.set(
        fehler instanceof Error ? fehler.message : 'E-Mail oder Passwort stimmt nicht.',
      );
      return;
    } finally {
      this.laeuft.set(false);
    }

    // Der Sprung steht ausserhalb: Scheitert er, ist der Nutzer trotzdem
    // angemeldet. „Anmeldung fehlgeschlagen" waere dann schlicht falsch --
    // und genau das stand hier, solange beides in einem try lag.
    //
    // `weiter` kommt aus der Adresse und kann auf eine Route zeigen, die es
    // nicht gibt -- etwa nach einem Umbau der Wege. Dann bleibt der Nutzer
    // nicht auf der Anmeldeseite sitzen, sondern landet bei seinen
    // Notizbuechern.
    const weiter = this.route.snapshot.queryParamMap.get('weiter') ?? '/notizbuecher';
    const angekommen = await this.router.navigateByUrl(weiter).catch(() => false);
    if (!angekommen && weiter !== '/notizbuecher') {
      await this.router.navigateByUrl('/notizbuecher').catch(() => false);
    }
  }
}
