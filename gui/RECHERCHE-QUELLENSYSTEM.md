# Recherche: Stand der Technik rund um das Quellensystem (2026-07-21)

> Ergebnis von sechs parallelen Recherche-Subagenten zu den Funktionen des Quellensystems.
> **Zweck:** Entscheidungsgrundlage, kein Umbauplan. Was davon umgesetzt wird, entscheidet der Mensch.
>
> **Belegregel dieses Dokuments:** Aussagen sind entweder mit Quelle belegt, oder sie sind als
> unbelegt gekennzeichnet. Die Agenten waren angewiesen, „selbst gelesen" von „aus dem
> Modellgedächtnis" zu trennen; diese Trennung ist hier erhalten.

---

## 0. Das Quellensystem in Funktionen

| # | Funktion | Wer/Was heute |
|---|---|---|
| 1 | Suchauftrag ableiten | `rechercheplaner` |
| 2 | Kandidaten finden | `gui/server/openalex.mjs` (reine Vorschlagsschicht) |
| 3 | Beschaffung + Ablage | **Mensch** (Grundgesetz 3), GUI-Upload |
| 4 | Textextraktion | `.claude/scripts/pdf-text-sidecar.py` |
| 5 | Sichtung (Durchgang 1) | `quellen-scanner` → Register + Landkarte |
| 6 | Zitierfähigkeitsprüfung | `quellenpruefer` → `CITABLE`/`VERWORFEN` |
| 7 | Gerichtete Extraktion (Durchgang 2) | `exzerpt-agent` → Belegstelle + Seite |
| 8 | Beleg-Buchführung | `claim-register.csv` + Anker `<!-- claim: … -->` |
| 9 | Beleg-Prüfung | `zitations-pruefer` (LLM) + `validate-citations.py` (deterministisch) |
| 10 | Bibliografische Metadaten | `literatur.bib`, CSL via `csl-repo.mjs` |
| 11 | Lückenanalyse | `quellen-landkarte.md`, `suchauftraege.md`, `search-log.md` |
| 12 | Korrektur | `gui/server/register-schreiben.mjs` |

---

## 1. Selbst nachgeprüft (nicht nur berichtet)

Diese Punkte wurden in dieser Sitzung am eigenen System bzw. an echten Quellen verifiziert:

| Befund | Beleg |
|---|---|
| Seitenangabe eines **wörtlichen** Zitats ist deterministisch prüfbar: `page.search_for()` (PyMuPDF) findet das Zitat auf der richtigen Seite, **nicht** auf einer falschen, und findet ein erfundenes Zitat nirgends | an einem 30-seitigen echten Paper getestet |
| PyMuPDF braucht **kein poppler** — läuft auf diesem Host | ebd. |
| `search-log.md` existiert, blieb im XAI-Testlauf aber **vollständig leer**, trotz 16 beschaffter Quellen | `git show archiv/thesis-xai-lauf:projekt/research/search-log.md` |
| **Kein CSL-Stil vorhanden** — weder Repo-Klon noch `projekt/build/stil.csl`; Pandoc fiele auf Chicago zurück | Dateisystem |
| Pandoc 3.10 erzeugt im DOCX **statischen Text**, null Word-Feldfunktionen (`fldChar`/`instrText` = 0) | Testbuild mit `--citeproc` |
| Umlaute/ß im DOCX korrekt (frühere Mojibake kam von der Konsole, nicht von Pandoc) | ebd. |
| Stichprobe der zitierten Forschung: arXiv:2604.03159 und arXiv:2606.23915 existieren, Titel/Autoren stimmen; die AUROC-0,53-Angabe ist wörtlich bestätigt | WebFetch gegen arxiv.org |
| Die Lancet-Zahlen stimmen — mit **einer Ziffernverdrehung** im Bericht (4.046 statt 4.406) | Retraction Watch, 07.05.2026 |

Die Ziffernverdrehung ist selbst ein Lehrstück: echte Quelle, korrekt referenziert, Zahl leicht
verfälscht — die Fehlerklasse „Partial Corruption", die ein reiner Registercheck nie fängt.

---

## 2. Ausdrückliche Nicht-Empfehlungen

- **Kein PRISMA-Flussdiagramm.** Für eine Bachelorarbeit ist ein „systematized review" (Grant &
  Booth 2009) bzw. semi-systematischer Ansatz (Snyder 2019) angemessen; volles PRISMA setzt
  Doppel-Screening voraus. *(Beide Primärquellen lagen hinter Paywalls, nur über Snippets erschlossen.)*
- **Kein Wechsel der PDF-Extraktion.** Der Sidecar-Ansatz mit Seitenmarken ist für Fließtext-Belege
  gleichwertig. GROBID scheidet unter Windows an der Docker-Pflicht aus (Doku: „cannot ensure support
  for Windows"), Nougat hat seit August 2023 kein Release.
- **Keine Zotero-API-Kopplung.** Nutzen liegt im Sammeln, nicht im Prüfstatus. Der manuelle Bruch
  entspricht ohnehin Grundgesetz 3.
- **Keine Drittanbieter-`.bib`-Validatoren.** Sie senden eigene Daten nach außen; ein eigenes
  Re-Resolve gegen Crossref/DataCite leistet dasselbe.
- **Pandocs statischer Text im DOCX ist kein Mangel**, sondern passt zur Einbahn-Übergabe
  (Grundgesetz 6). Live-Felder würden manuelle Word-Formatierung beim Aktualisieren zerstören.
  Der Feature-Wunsch dazu ist ein offener Pandoc-Issue (#9718, seit Mai 2024).

---

## 3. Befunde je Bereich

### 3.1 Zitat-Verifikation — der Ansatz ist näher am Forschungsstand als vermutet

- „Citation Anchors" werden in *BibTeX Citation Hallucinations in Scientific Publishing Agents*
  (Rao/Callison-Burch, arXiv:2604.03159, 03.04.2026 — **Existenz verifiziert**) ausdrücklich als
  wirksame Gegenmaßnahme genannt, zusammen mit deterministischer Prüfung und Verbatim-Retrieval.
  Die Zwei-Linien-Architektur (`validate-citations.py` + `zitations-pruefer`) entspricht
  architektonisch dem publizierten `sciwrite-lint` (arXiv:2604.08501).
- **Belegte Schwachstelle:** Attributionsmaße übertragen sich nicht zwischen Textsorten. Ein
  NLI-Scorer erreicht AUROC 0,90 bei kurzen Aussagen und fällt bei Langform auf **0,53 (Zufall)**
  (arXiv:2606.23915 — **verifiziert, Zitat wörtlich bestätigt**). Der `zitations-pruefer` ist ein
  LLM-Agent und trifft dieses Problem bei mehrsätzigen Exzerpten.
- **Seitengenaue Verifikation ist laut Recherche eine offene Lücke** — kein etabliertes Verfahren
  auffindbar, das prüft, ob eine Aussage wirklich auf Seite X steht. Der oben verifizierte
  `search_for()`-Ansatz schließt sie für wörtliche Zitate.
- Fehlerklassen, die dieses System systematisch übersieht: Partial Corruption (echte Quelle,
  verfälschte Zahl), Seitenzahl-Drift durch Übertragungsfehler, und
  Aggregationsfehler (zwei korrekte Claims ergeben kombiniert eine unbelegte Schlussfolgerung).

### 3.2 Extraktion

Docling (MIT, Windows nativ, `page_no`+`bbox` als Provenance-Feld) wäre die Alternative, falls
später Tabellen/Formeln/Referenzlisten strukturiert gebraucht werden oder gescannte PDFs auftreten.
Aktuell kein Anlass.

### 3.3 Metadaten

- **DOI-Content-Negotiation** (`https://doi.org/…` mit `Accept: application/x-bibtex` bzw.
  `application/vnd.citationstyles.csl+json`) ist der direkteste Weg zu sauberem BibTeX/CSL-JSON.
- Für **deutschsprachige Monografien** ist die **Deutsche Nationalbibliothek (SRU)** die Autorität,
  nicht Crossref/OpenAlex: dort hat jede Auflage eine eigene ISBN. Das trifft die Regel
  „Seitenzahlen binden an die Ausgabe" direkt. *(DNB-Details nur über Suchtreffer, vor Einsatz
  gegen dnb.de prüfen.)*
- **Preprint vs. Verlagsfassung:** Zitiert wird die gelesene Fassung. arXiv versioniert über `vN`;
  die konkrete Version gehört ins Register, nicht die versionslose ID.
- **BibTeX ist als Austauschformat verlustbehaftet** (Titel-Case, fehlende CSL-Felder) — Better
  BibTeX rät selbst zu CSL-JSON für Pandoc-Workflows.

### 3.4 Methodik

Echte Lücken: **Ausschlussgründe** werden nirgends festgehalten (der Weg von N Treffern zu den
übernommenen Quellen fehlt), und **Snowballing** kommt im `rechercheplaner` nicht vor, obwohl es für
eine Einzelperson ohne Datenbankzugang oft praktikabler ist als Blocksuche.

**Bias-Hinweis:** KI-gestützte Quellenvorschläge bevorzugen dokumentiert etablierte, englischsprachige
Literatur aus dem globalen Norden. Da die GUI OpenAlex-Vorschläge anzeigt, sollte der Mensch das
wissen und bewusst gegensteuern.

### 3.5 Hochschulvorgaben zur KI-Nutzung — der folgenreichste Bereich

**Kein Rechtsrat.** Wiedergabe dessen, was die Agenten an Primärquellen gelesen haben.

- **VG Kassel, Urteile vom 25.02.2026** (Az. 7 K 2134/24.KS, 7 K 2515/25.KS; einer der Fälle eine
  **Bachelorarbeit Informatik**): bereits **einmaliger ungekennzeichneter Einsatz generativer KI**
  kann die Grenze zur nicht mehr selbständigen Anfertigung überschreiten; Ausschluss von der
  Prüfungswiederholung bestätigt. Rechtskraft/Berufung nicht ermittelt.
- **Die Lage ist nicht einheitlich** — „Flickenteppich" ist der wörtliche Befund des
  Hochschulforums Digitalisierung (Diskussionspapier Nr. 38, Okt. 2025). Uni Innsbruck verlangt bei
  längeren Outputs Prompts im Anhang; die ZHAW **verbietet** deren Deklaration ausdrücklich. Die
  HTW Berlin führt vier Erklärungsvarianten parallel. Die HRK setzt keine eigenen Regeln und lehnt
  ein generelles KI-Verbot ab.
- **KI-Detektoren** gelten in der gefundenen deutschsprachigen Fachliteratur übereinstimmend als
  unzuverlässig; die Stellungnahme des Digitalen Lehre Hubs Niedersachsen (24.02.2025) rät vom
  Einsatz ab. Das VG München wertete Detektorergebnisse bisher nur als *ein Indiz*.
- **Kein gefundenes Formular ist auf ein Mehr-Agenten-System zugeschnitten.** Alle Vorlagen fragen
  „welches Tool". Eine ehrliche Antwort passt in keinen Vordruck — das gehört mit dem Prüfungsamt
  geklärt, nicht geraten.

**Systemseitige Folgerung:** `/vorgaben` sollte die KI-Regelung der Hochschule als **Pflicht-Input**
behandeln, nicht nur Zitierstil/Umfang/Form. Dort ist die Varianz am größten und ein Irrtum am
folgenreichsten.

---

## 4. Vorschläge, nach Aufwand

**Vor dem nächsten Testlauf (Aufgaben des Menschen):**
1. CSL-Stil besorgen und deutschen Output testen (`ebd.`, `S.` statt `p.`, „zitiert nach") — es ist
   aktuell **kein** Stil hinterlegt.
2. KI-Regelung der eigenen Hochschule klären.

**Klein, hoher Nutzen — ✅ alle drei umgesetzt am 2026-07-21:**
3. ~~Deterministischer Seitencheck~~ → **Regel 7** in `validate-citations.py`. Zitat auf anderer
   Seite = Fehler (blockiert), nirgends gefunden = Hinweis. An einem echten Paper gegengeprüft,
   Off-by-one über beide Nachbarseiten ausgeschlossen.
4. ~~PDF-Hash~~ → SHA-256 je Sidecar (`pdf-text-sidecar.py` schreibt, **Regel 8** im Gate prüft).
   Ausgetauschte PDF wird erkannt, Sidecar neu erzeugt, laut gemeldet.
5. ~~`search-log.md` sichtbar machen~~ → Hinweis im Abgleich, sobald Quellen im Register stehen und
   das Protokoll leer ist. Bewusst über den bestehenden Mechanismus, kein neues UI-Konzept.

**Mittel:**
6. `zitations-pruefer` satzweise statt absatzweise urteilen lassen.
7. Ausschlussgründe + Snowballing im `rechercheplaner`.
8. DOI-Content-Negotiation für `.bib`-Entwürfe (Ergebnis bleibt Vorschlag, `quellenpruefer` bestätigt).
9. `/vorgaben` um den KI-Nutzungspunkt erweitern; KI-Nutzungslog (Werkzeug, Zweck, Abschnitt,
   Übernahmegrad, Datum).

---

## 5. Grenzen dieser Recherche

- Sechs Agenten, ein Durchgang, keine gegenseitige Überprüfung der Berichte untereinander.
- Mehrere Primärquellen lagen hinter Paywalls (Grant & Booth 2009, Snyder 2019, Lancet-Volltext) und
  wurden nur über Sekundärquellen erschlossen.
- Die Hochschul-Befunde beruhen auf einer **Handvoll Institutionen**, nicht auf einer Erhebung. Aus
  ihnen folgt ausdrücklich **keine** Aussage der Form „in Deutschland gilt …".
- Kein Werkzeug wurde tatsächlich installiert oder ausgeführt; Tool-Aussagen beruhen auf
  Dokumentation. Ausnahme sind die in Abschnitt 1 selbst nachgeprüften Punkte.
- Die vollständigen Berichte mit allen Quellen-URLs stehen im Sitzungsverlauf, nicht in dieser Datei.
