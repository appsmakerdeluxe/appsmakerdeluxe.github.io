import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const docsUrl = new URL("../docs/tavlurio-backgammon-privacy/index.html", import.meta.url);
const publicUrl = new URL("../public/tavlurio-backgammon-privacy/index.html", import.meta.url);

 test("Tavlurio privacy copies match the ad-enabled, age-gated online release", async () => {
  const [docs, published] = await Promise.all([
    readFile(docsUrl, "utf8"),
    readFile(publicUrl, "utf8"),
  ]);
  assert.equal(docs, published, "docs and public privacy pages must stay byte-identical");
  assert.match(docs, /anonyme Online-Partien ohne Konto/);
  assert.match(docs, /nach drei abgeschlossenen Offline-Partien/);
  assert.match(docs, /mindestens 18 Jahre/);
  assert.match(docs, /nicht personalisiert/);
  assert.match(docs, /weder den Appstart noch eine laufende Partie/);
  assert.match(docs, /Geburtsdatum wird nicht gespeichert|eingegebene Geburtsdatum nicht gespeichert/);
  assert.match(docs, /Google's SDK documentation|Googles SDK-Dokumentation/);
  assert.doesNotMatch(docs, /Werbefunktion bleibt gesperrt|does not initialize the advertising SDK|later version may request/i);
  assert.match(docs, /href="terms\.html"/);
});
