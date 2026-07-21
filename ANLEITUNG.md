# Anleitung — Deine wissenschaftliche Arbeit mit dem Schreibsystem

Diese Anleitung ist für **alle** gedacht — du brauchst **keine** IT- oder Programmierkenntnisse.
Wenn du einen Chat bedienen und Dateien in Ordner legen kannst, kannst du dieses System bedienen.

> Kurz gesagt: Das System ist wie ein **kleines Team**, das dir bei der Arbeit hilft. Du bleibst
> die Autorin / der Autor und triffst alle wichtigen Entscheidungen. Das Team nimmt dir die
> Fleißarbeit ab — aber es **erfindet nie Quellen** und entscheidet nichts Wichtiges ohne dich.

---

## 1. Das Bild im Kopf

Stell dir ein Team aus Helfern vor, die du beauftragst:

- ein **Rechercheur**, der deine PDFs sichtet und ordnet,
- ein **Planer**, der pro Kapitel überlegt, *was* mit *welchem Beleg* gesagt wird,
- **ein einziger Schreiber**, der die Kapitel formuliert,
- mehrere **Korrektoren** (Zitate, roter Faden, kritischer Blick, Sprache), die nur prüfen und Hinweise geben — sie ändern deinen Text **nicht** selbst.

**Du bist Chefin/Chef.** An **vier Stellen** sagst du ausdrücklich „Ja, weiter" (das nennen wir
*Tore*). Dazwischen arbeitet das Team. So bleibt die Arbeit *deine* Arbeit, und nichts läuft
unkontrolliert durch.

**Ganz wichtig:** Quellen kommen **immer von dir**. Du suchst und lädst die PDFs herunter; das
System liest nur, was wirklich als Datei vorhanden ist. Dadurch kann es keine Quellen oder
Seitenzahlen erfinden.

---

## 2. Wie du mit dem System sprichst

Du arbeitest im Programm **Claude Code**. Das ist im Grunde ein **Chatfenster**: Du schreibst auf
Deutsch, was du möchtest, und drückst Enter.

Manche Aufgaben startest du mit einem kurzen **Befehl**, der mit einem Schrägstrich beginnt — zum
Beispiel `/vorgaben`. Tippe den Befehl ein, Enter, fertig. Das ist wie ein Knopf für einen festen
Ablauf.

Du musst dir nichts merken: Wenn du nicht weiterweißt, schreib einfach in eigenen Worten, was du
willst (z. B. „Wo stehen wir gerade?" oder „Lass uns mit Kapitel 2 anfangen").

> **Lieber klicken statt tippen?** Falls im Projektordner ein Unterordner `gui/` liegt: Dort gibt es
> eine Weboberfläche für genau dasselbe System — Doppelklick auf `gui/Cockpit-starten.bat` öffnet ein
> Fenster im Browser mit Knöpfen statt Chat-Befehlen, ganz ohne dieses Kapitel lesen zu müssen. Details
> in `gui/LIESMICH.md`. Ist der Ordner nicht da, gilt einfach diese Anleitung.

**Nichts geht verloren.** Auch wenn du den Computer ausschaltest: Der gesamte Stand liegt in
Dateien. Beim nächsten Mal genügt „**Wo stehen wir?**" — das System schaut in seine Fortschritts-
Datei (`status.md`) und macht dort weiter, wo ihr aufgehört habt.

---

## 3. Einmalig vorbereiten (Setup)

Das machst du nur **einmal** pro Arbeit.

**a) Pandoc** — das kleine Hilfsprogramm, das am Ende das Word-Dokument erzeugt — ist bereits
installiert. ✅ (Falls eine Meldung kommt, es fehle: Programm einmal neu starten.)

**a2) PDFs lesbar machen.** Damit das System deine hochgeladenen PDFs später tatsächlich lesen kann
(bei `/scan-quellen`), braucht dein Computer eines von zwei kleinen Zusatzprogrammen: `poppler` oder
`PyMuPDF`. Prüfe das nicht extra vorab — wenn eines fehlt, sagt dir das System das beim ersten Quellen-
Einlesen von selbst, mit einer klaren Installationsanweisung, statt einfach zu raten, was im PDF steht.

**b) Den Leitfaden deiner Hochschule bereitlegen.** Such das Dokument deiner Hochschule/deines
Lehrstuhls heraus, in dem die Vorgaben stehen (Zitierweise, Seitenzahl/Umfang, Schriftart,
Eigenständigkeitserklärung …). Lege es in den Ordner `projekt/` oder halte den Text bereit.

**c) Den Befehl `/vorgaben` ausführen.** Tippe `/vorgaben`. Das System liest den Leitfaden und
trägt die Regeln ein. Wo etwas unklar ist, **fragt es dich** — rate nicht, antworte einfach. Ergebnis
ist die Datei `projekt/vorgaben.md`. Dabei wird auch die richtige **Zitierstil-Datei** bestimmt (eine
sogenannte CSL-Datei). Wenn das System dich bittet, sie abzulegen, lädst du sie von der genannten
Stelle herunter und speicherst sie als `projekt/build/stil.csl`. (Bei Unsicherheit hilft dir das
System Schritt für Schritt.)

**d) Deinen Schreibstil hinterlegen.** Lege 2–3 **eigene frühere Texte** (z. B. alte Hausarbeiten,
als Datei) in den Ordner `projekt/stilreferenzen/`. Dann `/stilprofil` ausführen. Das System
beschreibt daraus *deinen* Stil und zeigt ihn dir zur Bestätigung. So klingt der spätere Text nach
**dir** und nicht nach Standard-KI.

**e) Optional:** Wenn deine Hochschule eine **Word-Vorlage** hat, lege sie als
`projekt/build/reference.docx` ab — dann sieht das fertige Dokument von Anfang an „richtig" aus.

---

## 4. Der Ablauf — Schritt für Schritt

Immer in dieser Reihenfolge. An den **TOR**-Stellen entscheidest *du*.

### Schritt 1 — Forschungsfrage  → **TOR 1**
Sag dem System dein Thema (z. B. „Mein Thema ist Growth Mindset im Grundschulunterricht"). Es
schlägt dir eine oder mehrere **Forschungsfragen** vor und stellt Rückfragen, um die Richtung zu
schärfen. Wenn die Frage passt, sagst du ausdrücklich **„freigegeben"** — das ist TOR 1.
*(Wichtig: Erst die Frage, dann alles andere. Die Struktur richtet sich nach der Frage, nicht nach
den zufällig vorhandenen PDFs.)*

### Schritt 2 — Gliederung  → **TOR 2**
Das System entwirft eine grobe **Kapitelstruktur** mit einem ungefähren Seiten-Budget pro Kapitel.
Du passt sie an und gibst sie frei (TOR 2).

### Schritt 3 — Quellen sammeln
Jetzt sagt dir das System, **wonach** du suchen solltest (Suchbegriffe, Datenbanken). **Du** suchst
in deiner Bibliothek / in Datenbanken, lädst die **echten PDFs** herunter und legst sie in den Ordner
`projekt/sources/`. Dann tippst du `/scan-quellen`. Das System sichtet die PDFs, ordnet sie der
Frage zu und sagt dir, **wo noch Literatur fehlt**. Du kannst jederzeit neue PDFs nachlegen und
`/scan-quellen` erneut ausführen.

**Wichtig:** Am Ende des Scans zeigt dir das System in einer kurzen Übersicht, was es zu jeder Datei
erkannt hat (Autor, Jahr, Auflage, worum es geht, wie relevant) — und **fragt dich, ob das stimmt**.
Hier kannst du Fehler korrigieren (z. B. einen falsch erkannten Autor) oder eine Quelle aussortieren,
bevor sie weiterverwendet wird. Schau kurz drüber; die Maschine liest die PDFs selbstständig und kann
sich verlesen.

**Und wenn das Gespräch nicht greift?** Im Cockpit hat jede Quelle einen kleinen **Korrigieren**-Knopf.
Damit änderst du die Angaben direkt — ohne einen Lauf zu starten. Setzt du eine Quelle dabei auf
„zitierfähig" oder „verworfen", verlangt das Formular eine **kurze Begründung**; sie landet in der
Quelle und in den festgehaltenen Entscheidungen deiner Arbeit. Den **Zitierschlüssel** kannst du nur
so lange ändern, wie noch nichts darauf verweist — sonst würden bestehende Belege ins Leere laufen,
und das System sagt dir, wo der Schlüssel überall hängt.

Danach tippst du `/pruefe-quellen`: Das prüft die gesichteten Quellen auf wissenschaftliche Eignung
und markiert sie — **nach deiner Bestätigung** — als „zitierfähig". Erst zitierfähige Quellen dürfen
im Text verwendet werden.

### Schritt 4 — Kapitel schreiben  → **TOR 3** und **TOR 4**
Pro Kapitel tippst du `/kapitel` und die Nummer, z. B. `/kapitel 2`. Dann passiert der Reihe nach:

1. Der Planer legt einen **Argumentationsplan** vor: Welche Aussage wird gemacht, mit welcher Quelle
   belegt? **Du gibst diesen Plan frei — das ist TOR 3, das wichtigste Tor.** (Hier steckt *dein*
   Denken drin. Lieber hier genau hinschauen als später einen fertigen Text reparieren.)
2. Das System holt die genauen Belegstellen aus deinen PDFs.
3. Der Schreiber verfasst das Kapitel — **nur** auf Basis des freigegebenen Plans und belegter Quellen.
4. Die Korrektoren prüfen (Zitate, roter Faden, kritischer Blick, Sprache) und melden Probleme.
   Findet sich etwas, bessert der Schreiber nach. Das wiederholt sich, bis alles sauber ist.
5. Du liest das fertige Kapitel und gibst es frei — **TOR 4**.

**Ein schon geschriebenes Kapitel später ändern?** Tippe `/ueberarbeiten 3 "..."` (Kapitelnummer +
was du ändern willst). Wichtig zu verstehen: Wenn du eine belegte Aussage inhaltlich änderst, ist der
alte Beleg vielleicht nicht mehr passend. Das System merkt sich (über unsichtbare Markierungen im
Text) **genau, welcher Beleg an welchem Satz hängt**, setzt nur den betroffenen Beleg auf „neu prüfen",
nimmt die Kapitelfreigabe für die geänderte Stelle zurück und prüft gezielt nach. So bleibt deine
Arbeit auch nach Änderungen lückenlos belegt — du kannst also bedenkenlos überarbeiten. Reine
Tippfehler-Korrekturen lösen das natürlich nicht aus.

### Schritt 5 — Ansehen und abgeben
- **Jederzeit** kannst du `/preview` tippen: Das erzeugt aus dem aktuellen Stand ein **Word-Dokument
  zum Anschauen** (in `projekt/build/out/`). So liest du ein echtes Dokument statt Rohtext.
- Einleitung und Fazit schreibt man **zuletzt**.
- Am Ende `/build-final`: Das System prüft erst streng, dass **jede** Behauptung belegt ist, und
  baut dann das **fertige Word-Dokument**. Gibt es ungeprüfte Quellen, **verweigert** es den Bau und
  sagt dir genau, was fehlt.
- Das fertige `.docx` liegt in `projekt/build/out/`. **Ab hier formatierst du in Word selbst** fertig
  (Deckblatt, Verzeichnisse, Feinschliff). Diese Word-Datei ist dann deine Arbeit — Änderungen darin
  fließen nicht mehr ins System zurück.

---

## 5. Die Befehle auf einen Blick

| Befehl | Was er tut (in einfachen Worten) |
|--------|----------------------------------|
| `/vorgaben` | Liest den Hochschul-Leitfaden ein und merkt sich die Regeln (Zitierweise, Umfang, Form). |
| `/stilprofil` | Lernt aus deinen alten Texten, wie *du* schreibst. |
| `/scan-quellen` | Sichtet die PDFs, die du abgelegt hast, und zeigt Lücken. |
| `/pruefe-quellen` | Prüft die gesichteten Quellen und macht sie (nach deiner Bestätigung) zitierfähig. |
| `/kapitel 2` | Schreibt **ein** Kapitel — mit deinen Freigaben an TOR 3 und TOR 4. |
| `/ueberarbeiten 3 "..."` | Ändert ein bestehendes Kapitel sicher — passt die Belege automatisch an und prüft neu. |
| `/preview` | Macht aus dem aktuellen Stand ein Word-Dokument zum Anschauen. |
| `/build-final` | Baut das endgültige Word-Dokument — aber nur, wenn alle Belege sauber sind. |
| `/neue-arbeit` | Sichert die alte Arbeit und leert `projekt/` für eine neue. |

Du musst dir das nicht merken. Frag im Zweifel einfach: „Welcher Befehl macht …?"

---

## 6. Worauf du dich verlassen kannst (Sicherheit)

- **Keine erfundenen Quellen.** Das System arbeitet nur mit PDFs, die wirklich in `projekt/sources/`
  liegen. Was es nicht belegen kann, schreibt es nicht — es meldet die Lücke.
- **Dein Text ist geschützt.** Nur der Schreiber darf Kapitel ändern. Die Korrektoren dürfen *nur
  Hinweise geben*, nichts umschreiben. Das ist technisch abgesichert.
- **Die Forschungsfrage und Gliederung** kann das System nicht eigenmächtig ändern — nur du.
- **Das Schlusstor.** Vor dem fertigen Dokument prüft das System **formal** jede Quellenangabe: Ist die
  Quelle freigegeben (`CITABLE`), steht sie im Literaturverzeichnis, gibt es einen geprüften Beleg dazu,
  ist kein Platzhalter übrig? Stimmt etwas nicht, gibt es **kein** fertiges Dokument, sondern eine klare
  Fehlerliste. Wichtig und ehrlich: Diese Maschine prüft, dass die *vorhandenen* Angaben sauber sind —
  ob wirklich **jede** belegpflichtige Aussage eine Quelle hat, prüfen der „Zitate-Korrektor"
  (`zitations-pruefer`) und **du**. Verlass dich nicht allein auf den automatischen Schritt.
- **Seitenzahlen werden nachgeschlagen, nicht geglaubt.** Bei wörtlichen Zitaten sucht das System die
  Stelle in der PDF. Steht sie auf einer **anderen** Seite als angegeben, wird das Dokument nicht
  gebaut und die richtige Seite genannt. Wird das Zitat **nirgends** gefunden, gibt es nur einen
  Hinweis und der Bau läuft weiter — Trennstriche am Zeilenende und verschmolzene Buchstaben machen
  richtige Zitate oft unauffindbar. Der Hinweis sagt aber auch die andere Möglichkeit: dass das Zitat
  so nicht in der Quelle steht. **Dann schau selbst nach.**
- **Tauschst du eine PDF aus, merkt das System es.** Legst du z. B. eine neuere Auflage unter
  demselben Dateinamen ab, wird das erkannt und laut gemeldet — denn Seitenzahlen gelten immer für
  die Ausgabe, die tatsächlich vorlag. Die bereits gesammelten Belege aus dieser Quelle musst du
  danach prüfen.

---

## 7. Was **du** selbst tun musst

Das System ist Unterstützung, kein Ersatz. Bei dir bleiben:

- die **Literatur suchen und herunterladen** (echte PDFs bereitstellen),
- die **inhaltlichen Entscheidungen** und die endgültige Argumentation,
- die **Freigaben** an den vier Toren,
- die **Feinformatierung in Word** am Ende,
- die **Abgabe** und die **Eigenständigkeits-/KI-Erklärung** — die wissenschaftliche Verantwortung
  liegt bei dir.

---

## 8. Was tun, wenn … (kleine Hilfe)

- **„Ich weiß nicht, wo wir stehen."** Schreib „**Wo stehen wir?**". Das System liest `status.md`
  und sagt dir den nächsten Schritt.
- **Es sagt „BLOCKED".** Das ist gut, kein Fehler! Ein Korrektor hat ein Problem gefunden. Das System
  bessert nach und legt es dir danach wieder vor.
- **„Wo ist mein Word-Dokument?"** Im Ordner `projekt/build/out/`. Erzeugen mit `/preview`
  (Zwischenstand) oder `/build-final` (Endfassung).
- **Ich will die Forschungsfrage doch ändern.** Sag es einfach. Eine Änderung der Frage ist eine
  bewusste Entscheidung — das System fragt dich und hält sie fest.
- **„Es hat etwas nicht gemacht / etwas blockiert."** Lies die Meldung — sie erklärt in Klartext,
  was und warum. Im Zweifel das System fragen: „Was bedeutet diese Meldung?"
- **Ich habe das Programm neu gestartet.** Kein Problem — siehe „Wo stehen wir?". Es geht nichts
  verloren.
- **Pandoc-Meldung beim `/preview`/`/build-final`.** Programm einmal neu starten (damit Pandoc
  gefunden wird). Hilft das nicht, das System um Hilfe bitten.

---

## 9. Eine neue Arbeit später (z. B. eine Hausarbeit)

Dieses System ist wiederverwendbar. Für eine neue Arbeit nutzt du **dieselbe Maschine**, nur mit
leerem Inhalt. Tippe `/neue-arbeit`: Das System **sichert** zuerst deine alte Arbeit (in einen
Archivordner — es geht nichts verloren), fragt dich um Bestätigung und **leert** dann den
`projekt/`-Ordner auf den Ausgangszustand. So wandert nichts aus der alten Arbeit (Stilprofil,
Vorgaben, Quellen) versehentlich in die neue. Danach startest du wieder bei Schritt 1 (`/vorgaben`)
mit dem Leitfaden der neuen Arbeit.

---

*Technische Details (für Interessierte) stehen in `README.md`, `CLAUDE.md` und `docs/SPEC.md` — für
die normale Nutzung brauchst du sie nicht.*
