import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  type OnDestroy,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

/**
 * Ein modaler Dialog. Markup und Klassen aus `design-reference`.
 *
 * Der Inhalt wird projiziert: Die Referenz zeigt mal `.dialog__body` plus
 * `.dialog__foot` nebeneinander, mal beide in einem `<form>`. Beides bleibt
 * so moeglich, ohne dass diese Komponente die Form vorschreibt.
 *
 * Was sie uebernimmt, ist das Verhalten, das die Referenz unter Abschnitt 6
 * nennt: Esc schliesst, der Fokus liegt beim Oeffnen im Dialog und kehrt
 * danach auf das ausloesende Element zurueck, und solange er offen ist,
 * verlaesst die Tabulatortaste ihn nicht.
 *
 * Kein natives `<dialog>`: Es bringt die Fokusfalle zwar mit, aber auch
 * seinen eigenen `::backdrop` und ein eigenes Kastenmodell. Die Referenz
 * gestaltet `.backdrop` und `.dialog` selbst, bis hin zum Bottom-Sheet auf
 * schmalen Geraeten -- das waere dann zweimal beschrieben.
 */
/**
 * Die offenen Dialoge, in der Reihenfolge ihres Erscheinens.
 *
 * Modulweit und nicht als Dienst: Der Stapel beschreibt eine Eigenschaft des
 * Dokuments -- es gibt nur eines -- und nicht einen Zustand, den jemand
 * einspeisen koennte.
 */
const STAPEL: Dialog[] = [];

/** Steht gerade ein Dialog offen?
 *
 * Fuer alles andere, das auf Escape hoert: Die Blase der Fundstelle etwa darf
 * sich nicht mitschliessen, wenn die Taste dem Dialog darueber gilt. Ohne
 * diese Auskunft muesste jeder Zuhoerer im Baum nachsehen, und genau das ging
 * in F-44 schon einmal schief.
 */
export function dialogOffen(): boolean {
  return STAPEL.length > 0;
}

@Component({
  selector: 'app-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './dialog.css',
  host: {
    '(document:keydown.escape)': 'beiEscape()',
  },
  template: `
    <div class="backdrop">
      <div
        #kasten
        class="dialog"
        [class.dialog--wide]="weit()"
        [class.dialog--vollbild]="vollbild()"
        [attr.role]="warnung() ? 'alertdialog' : 'dialog'"
        aria-modal="true"
        [attr.aria-labelledby]="titelId()"
        [attr.aria-describedby]="textId()"
        [attr.data-testid]="pruefname()"
        (keydown)="fokusHalten($event)"
      >
        <ng-content />
      </div>
    </div>
  `,
})
export class Dialog implements OnDestroy {
  /** Id der Ueberschrift im projizierten Inhalt. */
  readonly titelId = input.required<string>();
  /** Id des beschreibenden Absatzes, falls es einen gibt. */
  readonly textId = input<string | null>(null);
  /** `dialog--wide` der Referenz. */
  readonly weit = input(false);
  /** Auf schmalen Geraeten das ganze Fenster statt des Bottom-Sheets. */
  readonly vollbild = input(false);
  /** Loeschen und andere Warnungen: `role="alertdialog"`. */
  readonly warnung = input(false);
  readonly pruefname = input<string | null>(null);

  readonly schliessen = output<void>();

  private readonly kasten = viewChild.required<ElementRef<HTMLElement>>('kasten');

  /**
   * Esc schliesst -- aber nur das Innerste.
   *
   * Seit in einem Dialog ein Menue stehen kann ("Quellen verwalten"), gibt es
   * zwei Dinge, die Esc schliessen koennte. Beide horchen auf `document`, und
   * dort entscheidet die Reihenfolge der Anmeldung, nicht die Verschachtelung:
   * Der Dialog entsteht zuerst, also lief sein Horcher zuerst, und ein Esc bei
   * offenem Menue schloss den ganzen Dialog mitsamt Menue. Gemessen am
   * 2026-12-30 im Abgleich.
   *
   * Deshalb wird nicht auf die Reihenfolge gebaut, sondern nachgesehen: Steht
   * im Dialog ein offenes Menue, schliesst dieses sich selbst, und der Dialog
   * bleibt. Das Menue rendert `.menu` nur, solange es offen ist.
   */
  protected beiEscape(): void {
    // Nur der oberste Dialog. Zwei uebereinander -- "Quellen verwalten" und
    // darueber die Rueckfrage vor dem Entfernen -- horchen beide auf
    // `document`, und ein Esc raeumte beide zugleich weg. Der Nutzer wollte
    // die Rueckfrage zuruecknehmen und stand wieder in der Ansicht.
    if (STAPEL.at(-1) !== this) {
      return;
    }
    if (this.kasten().nativeElement.querySelector('.menu')) {
      return;
    }
    this.schliessen.emit();
  }
  /** Wo der Fokus lag, bevor der Dialog aufging. */
  private readonly vorher = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.ownerDocument
    .activeElement as HTMLElement | null;

  constructor() {
    STAPEL.push(this);

    // Erst nach dem Rendern: Vorher gibt es das Feld noch nicht, auf das der
    // Fokus gehoert. Dieselbe Falle wie beim Zeichnen an `querySelector`.
    afterNextRender(() => {
      const ziel = this.fokussierbare()[0];
      ziel?.focus();
    });
  }

  /**
   * Gibt den Fokus dorthin zurueck, wo er herkam.
   *
   * Im Abbau und nicht als oeffentliche Methode: Der Dialog verschwindet
   * ueber `@if` in der Vorlage, und der Aufrufer haette an jeder einzelnen
   * Stelle daran denken muessen -- einmal vergessen, und der Fokus landet
   * beim Seitenanfang. So kann es gar nicht erst vergessen werden.
   *
   * Die Referenz verlangt das ausdruecklich: "danach zurueck auf den
   * Auslappen-Knopf".
   */
  ngOnDestroy(): void {
    const stelle = STAPEL.indexOf(this);
    if (stelle >= 0) {
      STAPEL.splice(stelle, 1);
    }
    this.vorher?.focus();
  }

  /**
   * Was im Dialog den Fokus annehmen kann, in Dokumentreihenfolge.
   *
   * Bewusst ohne Sichtbarkeitspruefung: Ein `offsetParent`-Vergleich saehe
   * nach Sorgfalt aus, haette hier aber nichts auszusortieren -- die Dialoge
   * der Referenz blenden kein Bedienelement aus, sie zeigen hoechstens einen
   * Fehlertext mehr, und der nimmt keinen Fokus an. Dafuer waere der
   * Vergleich an zwei Stellen falsch: Angaben zum Layout gibt es ausserhalb
   * eines echten Browsers nicht, und fest positionierte Elemente haben von
   * sich aus keinen `offsetParent`. Beides zusammen hiesse: Die Liste ist
   * leer, die Fokusfalle greift nie, und es faellt nicht auf.
   */
  private fokussierbare(): HTMLElement[] {
    const auswahl =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]),' +
      ' textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(this.kasten().nativeElement.querySelectorAll<HTMLElement>(auswahl));
  }

  /**
   * Haelt den Fokus im Dialog.
   *
   * Ohne das wandert er hinter den Schleier auf die Seite darunter -- die
   * dort sichtbar, aber nicht bedienbar ist. Wer mit der Tastatur arbeitet,
   * tabbt dann in einen Bereich, den er nicht sieht.
   */
  protected fokusHalten(ereignis: KeyboardEvent): void {
    if (ereignis.key !== 'Tab') {
      return;
    }
    const kandidaten = this.fokussierbare();
    if (kandidaten.length === 0) {
      return;
    }
    const erster = kandidaten[0];
    const letzter = kandidaten[kandidaten.length - 1];
    const aktiv = document.activeElement;

    if (ereignis.shiftKey && aktiv === erster) {
      ereignis.preventDefault();
      letzter.focus();
    } else if (!ereignis.shiftKey && aktiv === letzter) {
      ereignis.preventDefault();
      erster.focus();
    }
  }
}
