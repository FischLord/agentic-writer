// Regressionstests fuer die Release-Fixes: Test-Skript deckt server+web ab,
// license-Feld vorhanden, Cockpit-starten.bat prueft die Node-Version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const guiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("package.json: test-Skript deckt server- UND web-Tests ab", () => {
  const pkg = JSON.parse(readFileSync(path.join(guiRoot, "package.json"), "utf8"));
  const testSkript = pkg.scripts && pkg.scripts.test;
  assert.ok(testSkript, "kein test-Skript in package.json gefunden");
  assert.match(testSkript, /server\/\*\.test\.mjs/, "test-Skript deckt server/*.test.mjs nicht ab");
  assert.match(testSkript, /web\/\*\.test\.mjs/, "test-Skript deckt web/*.test.mjs nicht ab");
});

test("package.json: license-Feld ist gesetzt", () => {
  const pkg = JSON.parse(readFileSync(path.join(guiRoot, "package.json"), "utf8"));
  assert.equal(typeof pkg.license, "string", "license-Feld fehlt");
  assert.notEqual(pkg.license.trim(), "", "license-Feld ist leer");
});

test("Cockpit-starten.bat: prueft die Node-Version, nicht nur die Existenz von node", () => {
  const bat = readFileSync(path.join(guiRoot, "Cockpit-starten.bat"), "utf8");
  assert.match(bat, /where node/, "Existenzpruefung von node fehlt weiterhin");
  // Muss die grosse Node-Versionsnummer auslesen und gegen 20 pruefen.
  assert.match(
    bat,
    /versions\.node\.split\('\.'\)\[0\].*<\s*20/,
    "es fehlt eine Pruefung, ob die Node-Major-Version < 20 ist"
  );
  // chcp 65001 (Umlaute) muss unveraendert bleiben.
  assert.match(bat, /chcp 65001/, "chcp 65001 wurde entfernt, Umlaute waeren betroffen");
});

test("gui/README.md verweist auf LIESMICH.md statt Inhalt zu duplizieren", () => {
  const readme = readFileSync(path.join(guiRoot, "README.md"), "utf8");
  assert.match(readme, /LIESMICH\.md/, "README.md verweist nicht auf LIESMICH.md");
  assert.ok(readme.length < 1000, "README.md sollte knapp sein, kein Duplikat von LIESMICH.md");
});
