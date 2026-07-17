# Das Cockpit — deine Arbeit im Browser steuern

Dieses Cockpit ist eine **Weboberfläche** für das Schreibsystem. Statt Befehle zu tippen, klickst du
Knöpfe; statt in Ordnern zu suchen, siehst du alles auf einer Seite. Das eigentliche Schreibsystem
(die „Helfer", die Tore, die Quellenprüfung) bleibt unverändert — das Cockpit ist nur die Sicht darauf.

> Du brauchst **keine** Programmierkenntnisse. Wenn du einen Browser bedienen kannst, kannst du das.

---

## Einmalig: Voraussetzungen

1. **Node.js** — das Programm, auf dem das Cockpit läuft. Falls noch nicht vorhanden, einmalig von
   <https://nodejs.org> installieren (die Version 20 oder neuer, „LTS").
2. **Claude Code muss angemeldet sein.** Das Cockpit nutzt deine bestehende Anmeldung — du brauchst
   **keinen** zusätzlichen Schlüssel. Falls du Claude Code noch nie benutzt hast: einmal das Programm
   `claude` starten und dem Login folgen. Danach weiß das Cockpit Bescheid.

---

## Starten

**Doppelklick auf `Cockpit-starten.bat`.**

Beim ersten Mal holt es kurz ein paar Bausteine (einmalig, dauert eine Minute). Danach öffnet sich das
Cockpit von selbst im Browser. Falls nicht, öffne den Browser und gib ein:

```
http://localhost:4173
```

Das schwarze Fenster, das dabei aufgeht, bitte **geöffnet lassen**, solange du arbeitest — es ist der
Motor. Zum Beenden einfach das Fenster schließen.

---

## Was du im Cockpit siehst

Drei Bereiche:

- **Links — Wo stehe ich?** Ganz oben steht immer, *was als Nächstes dran ist*, mit dem passenden Knopf.
  Darunter die vier Tore (deine Entscheidungspunkte), die Einrichtung und deine Kapitel.
- **Mitte — Was passiert gerade?** Hier läuft live mit, was das System tut. Wenn eine Entscheidung
  ansteht (ein *Tor*), erscheint hier die Frage mit den Knöpfen **Freigeben**, **Änderungen anfordern**
  und **Ich will das besprechen**.
- **Rechts — Deine Quellen.** Lade PDFs per Klick hoch (oder zieh sie hinein). Du siehst, welche schon
  geprüft und zitierfähig sind. Ganz unten liegen deine fertigen Word-Dokumente zum Öffnen.

Oben rechts kannst du zwischen hellem und dunklem Aussehen wechseln.

---

## Der Ablauf — dem „Was ist als Nächstes dran?" folgen

Du musst dir nichts merken. Die Karte oben links führt dich Schritt für Schritt:

1. **Vorgaben einlesen** — den Leitfaden deiner Hochschule hinterlegen.
2. **Stilprofil erstellen** — 2–3 eigene frühere Texte, damit der spätere Text nach dir klingt.
3. **Forschungsfrage** — dein Thema nennen, gemeinsam schärfen, freigeben (das ist Tor 1).
4. **Gliederung** — grobe Kapitelstruktur, freigeben (Tor 2).
5. **Quellen** — echte PDFs hochladen, sichten, auf Zitierfähigkeit prüfen.
6. **Kapitel** — pro Kapitel: erst den Argumentationsplan freigeben (Tor 3, das wichtigste), dann
   schreiben und prüfen lassen, dann das fertige Kapitel freigeben (Tor 4).
7. **Endfassung** — ganz zuletzt das fertige Word-Dokument bauen.

An den **Toren** entscheidest immer *du*. Nichts läuft ungefragt durch.

---

## Sicherheit — worauf du dich verlassen kannst

- **Nichts läuft ohne dich weiter.** An jedem Tor hält das System an und wartet auf deine Entscheidung.
- **Deine Arbeit ist geschützt.** Auch wenn du das Fenster schließt oder der Computer neu startet: Der
  Stand liegt in Dateien. Beim nächsten Start machst du dort weiter, wo du aufgehört hast.
- **Nur ein Cockpit gleichzeitig.** Startest du es versehentlich zweimal, merkt es das und sagt es dir —
  damit sich nicht zwei Motoren in die Quere kommen.
- **Keine erfundenen Quellen.** Das System arbeitet nur mit PDFs, die du wirklich hochgeladen hast.

---

## Wenn etwas klemmt

- **„Node.js wurde nicht gefunden."** Einmal von <https://nodejs.org> installieren, Fenster schließen,
  `Cockpit-starten.bat` erneut doppelklicken.
- **Der Browser bleibt leer.** Kurz warten und die Seite neu laden. Steht oben ein rotes Band „Keine
  Verbindung", ist der Motor (das schwarze Fenster) geschlossen — einfach wieder starten.
- **„Der Port 4173 ist schon belegt."** Das Cockpit läuft bereits. Öffne einfach
  <http://localhost:4173> im Browser.
