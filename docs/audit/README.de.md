# Offline-Prüfung eines digitalen Kalibrierscheins

[English](README.md) · [Anforderungsmatrix](traceability.json) · [Ausführbares Beispiel](../../scripts/audit-offline.mjs)

Das Beispiel prüft dieselbe synthetische Spannungsmessung in zwei signierten
Formaten. Es beantwortet drei Fragen getrennt. Welche Bytes wurden signiert?
Welcher unabhängig freigegebene Schlüssel bestätigt die Signatur? Welche
Entscheidung folgt aus der Messung und der vereinbarten Regel?

Mit dem [Offline-CLI](cli.md) kannst du eigene XML- und COSE-Zertifikate sowie
signierte Prüfpakete prüfen. `dcc-audit verify` gibt die Entscheidung als JSON
oder CBOR aus. `dcc-audit create` signiert den Bericht und prüft das Paket vor
dem Speichern erneut. Für einen einzelnen Kalibrierschein liefert die
Beispielrichtlinie `REVIEW_REQUIRED`.

## 1. Prüfung vorbereiten und wiederholen

Eine unabhängig authentisierte Revision mit Lockfile und
[Beispieldaten](../../tests/assets/audit/) in einem sauberen Arbeitsverzeichnis
verwenden. Geeignet sind Node.js 24.11.0 mit npm 11 oder eine unterstützte
neuere Build-Umgebung. Vor der Netztrennung den npm-Cache mit
`npm ci --no-audit --no-fund` auf demselben Betriebssystem mit gleicher
Architektur und Werkzeugversion befüllen. Den Cache zusammen mit dem Checkout
übertragen oder die installierten Abhängigkeiten behalten.

Die folgenden Befehle im Projektstamm in einer Umgebung ohne Netzwerkzugriff
ausführen. Bei bereits installierten Abhängigkeiten die Zeile mit `npm ci`
überspringen. Sie ersetzt `node_modules`. Fehlt ein Paket im Cache, zunächst
die im Lockfile festgelegte Version bereitstellen.

```sh
git rev-parse HEAD
git status --short
node --version
npm --version
npm ci --offline --no-audit --no-fund
npm run verify
npm run audit:offline -- --write audit-run
npm run audit:offline -- --check audit-run
```

`verify` baut beide Paketeinstiegspunkte und führt die Tests aus. Dazu gehört
der Vergleich mit den vier festgelegten Ausgabedigesten in
[offlineAudit.test.ts](../../tests/offlineAudit.test.ts). Für eine kurze Prüfung
mit installierten Abhängigkeiten genügen `npm run build` und
`npm run audit:offline`. Dafür sind weder Browser-Downloads noch private
Schlüssel, Python oder externe Schemadienste erforderlich.

`--write` benötigt ein neues Verzeichnis. Es enthält anschließend
`xml.report.json`, `xml.report.cbor`, `cbor.report.json` und `cbor.report.cbor`.
Der erste Teil des Namens bezeichnet die Eingabe, die Endung das Berichtsformat.
Ein zweiter Prüfer kann das unveränderte Verzeichnis mit `--check` gegen
dieselbe authentisierte Revision prüfen. Beide Läufe geben die SHA-256-Werte
und jeweils zweimal `authenticated, XSD and Schematron valid, conditionalPass`
aus. Fehlende Eingaben, ungültige Signaturen, unerwartete Ergebnisse oder
bereits ein zusätzlicher Zeilenumbruch im gespeicherten Bericht führen zu
einem Fehlercode. Bei Abweichungen die Originale sichern und die Ursache
klären, bevor Referenzwerte geändert werden.

## 2. Schlüssel zuordnen und signierte Bytes prüfen

| Datei in `tests/assets/audit/` | SHA-256 der Originalbytes |
| --- | --- |
| `voltage.xml` | `5a1f9f328a29e6a50e554b323531d288331da535517ea21377c8bf81c8c4d702` |
| `voltage.cbor` | `b604fad17ebc64765a65e5568e036698921f79d67e7917c199875cf561df35a3` |
| `lab.spki` | `e2da7c657a060eb5e0692bde1504e30be3f9a0d02f1c0df6bb61b2170683670a` |

1. Die ursprünglichen UTF-8-Bytes oder die binäre COSE-Nachricht aufbewahren.
   BOM, Leerzeichen und externe authentisierte Daten (AAD) beibehalten.
   `source.length` und `source.sha256` vergleichen. Eine erneute Serialisierung
   des Modells kann andere Bytes erzeugen.
2. Das Beispiel prüft den öffentlichen Ed25519-Schlüssel im DER-Format
   SubjectPublicKeyInfo gegen einen fest hinterlegten Hash. Das
   `DCCTrustProfile` verwendet die ID `audit-demo`, Revision `1`, Schlüssel-ID
   `lab` und Richtlinie `RequireAllPresentValid`. Der private Schlüssel ist
   nicht enthalten. Im Betrieb die Richtlinie und die berechtigten Schlüssel
   unabhängig authentisieren. Die freigegebene Konfiguration mit
   `DCCTrustProfile.bind` an die Schlüssel binden und `trust.sha256` vergleichen.
   Keine Vertrauensanker ungeprüft aus dem Kalibrierschein oder Bericht übernehmen.
3. Bei XML prüft `DCCAuditReport.verifyXml` das Originaldokument. SHA-256 des
   transformierten, kanonischen `payload` mit beiden Base64-Referenzwerten in
   `signers[0].xmlReference` vergleichen. Die Signatur umfasst das kanonische
   `SignedInfo` in `signedInput`. Externe Referenzen werden abgelehnt.
4. Bei mCBOR-DCC v1 prüft `verifyMcbor` die äußere COSE_Sign-Nachricht (Tag 98).
   Die geschützten Header der Nachricht und des Signierenden, `externalAad`
   (hier leer), Nutzdaten und die daraus gebildete `Sig_structure` in
   `signedInput` prüfen. Eingebettete XML-Signaturen erfordern eine eigene Prüfung.
   Bei einer mitgelieferten X.509-Kette verlangt das Audit im geschützten Header
   des Signierenden entweder `x5chain` oder ein passendes `x5t`. Letzteres bindet
   nur das DER-Blattzertifikat. Das Audit prüft den Signaturschlüssel anhand des
   Vertrauensprofils. Eine Zertifikatspfadprüfung erfolgt separat.
   Siehe [X.509-Bindung](../cose.md#x509-signer-binding).
5. Das Skript prüft beide Signaturwerte zusätzlich mit Node crypto, dem festgelegten
   öffentlichen Schlüssel und den aufgezeichneten Bytes. Diese unabhängige
   Gegenprüfung betrifft die Signaturoperation. Kanonisierung und COSE-Aufbereitung
   übernimmt die Bibliothek. [audit.test.ts](../../tests/audit.test.ts) enthält
   Tests für Referenzwerte, Header und AAD.

## 3. Prüfergebnis auswerten und Messung beurteilen

`report.result.accepted` setzt eine erfolgreiche Authentifizierung, die erfüllte Signaturrichtlinie und den Status `valid` für XSD und Schematron voraus. Die gespeicherten Nachweise in `report.data.result` bleiben in Version 1 unverändert.

| Nachweis | Auswertung |
| --- | --- |
| `signers[].attempts`, `integrity`, `keyTrust`, `authenticated` | Jeden Schlüsselversuch und Fingerabdruck prüfen. Eine gültige Signatur mit einem mitgelieferten Schlüssel allein belegt keine vertrauenswürdige Identität. |
| `checks`, `result.policyStatus`, `result.allValid` | Stimmen Richtlinie und aktivierte Prüfungen? Sind sie bestanden? Zusätzlich `authenticated` verlangen. |
| `schemas`, `result.schema`, `result.schematron`, `findings` | Schema-Hashes vergleichen. Hier müssen beide Statuswerte `valid` sein. Auch bei Erfolg Schweregrad, Code und Pfad der Befunde prüfen. |
| `calculations` | Mit den freigegebenen externen Parametern und dem authentisierten Messwert nachrechnen. Die Signatur des Kalibrierscheins umfasst das ergänzte Rechenprotokoll nicht. |

Das Beispiel aktiviert beide Validierungen ausdrücklich. Die eingebetteten
Schemata prüfen die Struktur nach DCC 3.4.0-rc.4 und D-SI 2.3.0. Das zusätzliche
Vanaheimr-Profil prüft die Semantik. `notChecked` reicht hier nicht aus.
Für das ursprüngliche XML `parseValidated` verwenden. Bei der Serialisierung
des Modells können doppelte Felder verschwinden. `parseAuto` allein
authentisiert keine COSE-Nachricht.

Der einzige signierte Messwert beträgt **0,900 V** mit einer erweiterten
Messunsicherheit von **0,20 V** und Erweiterungsfaktor 2. Der Prüfer gibt die
obere Toleranzgrenze **1,000 V** und den Multiplikator **0,5** vor. Der
Schutzabstand beträgt **0,100 V**. Die obere Akzeptanzgrenze liegt damit bei
**0,900 V**. Genau auf dieser inneren Grenze ergibt die gewählte Regel
`nonBinary` den Status **conditionalPass**. Die binäre Regel ergäbe **pass**.
Dezimalstellen, Einheit und vereinbarte Regel erhalten. Für ergänzende GUM-
oder Monte-Carlo-Auswertungen außerdem Rohwerte, Kovarianz, Sensitivitäten,
Rundung, Modellrevision, Seed und Anzahl zulässiger Versuche sichern.
Ein Seed allein reproduziert kein geändertes Modell.

## 4. Prüfer und signierte Prüfpakete kontrollieren

Zertifikatssignaturen und separate Prüfersignaturen nutzen dieselbe [COSE-Implementierung](../cose.md).
Die Prüfung rekonstruiert die geschützten Header aus lokalem Prüferprofil und Signaturzweck.
Sie verwendet die ursprünglichen Bytes des Berichts oder Manifests ohne erneute Kodierung.

Das Offline-Skript prüft zusätzlich zwei [signierte Pakete](package-v1.md).
Der öffentliche Prüfschlüssel `reviewer.spki` hat einen eigenen festgelegten
Fingerabdruck. Jedes Paket enthält das Original, externe authentisierte Daten,
den deterministischen CBOR-Bericht, beide Vertrauenskonfigurationen und die
separate Berichtssignatur. Ein zusätzlich signiertes Manifest bindet die
sechs Bestandteile aneinander. Das Skript prüft die Signaturen des Prüfers,
wiederholt die Prüfung des Kalibrierscheins und berechnet die Entscheidung
zur Spannung erneut. Die vier Ausgabedateien von `--write` bleiben unverändert.

Die Freigabe der Prüfschlüssel unabhängig von der des Labors verwalten.
`DCCAuditPackage.open` prüft die Nachweise des Prüfers. Mit
`DCCAuditPackage.verify` werden zusätzlich die Originaldaten mit lokal
vorgegebenen Einstellungen und neu ermittelten Rechenprotokollen geprüft.
Auch ein negatives Ergebnis darf signiert werden. Deshalb beide Urteile
getrennt auswerten.

## 5. Unabhängige Akzeptanzrichtlinie anwenden

Das Offline-Skript lädt [voltage.policy.json](../../tests/assets/audit/voltage.policy.json)
und vergleicht den SHA-256-Wert der normalisierten Richtlinie mit
`46f9a2d76c4f6ab4973a0141f2a10e4cb068c4ef798f1e50253c86c7f618a430`.
Pro Paket gibt es eine lokale Entscheidung aus. Beide Beispiele verlangen
einen unabhängigen Prüfer, erfolgreich geprüfte XSD- und Schematron-Regeln
sowie mindestens einen zugelassenen Ed25519-Schlüssel des Labors.
Die Richtlinie akzeptiert das bedingte Bestehen bei 0,900 V ausdrücklich.
Eine neue Revision mit `acceptConditionalPass` auf `false` lehnt denselben
Bericht mit `DECISION_DENIED` ab.

Im eigenen Betrieb Richtlinie und Fingerabdruck unabhängig freigeben.
`decision.accepted` prüfen und `decision.reasons` zusammen mit den
Originalnachweisen aufbewahren. Die lokale Entscheidung bleibt vom signierten
Bericht getrennt. Das [Profil v1](policy-v1.md) beschreibt die Felder,
den extern vorzugebenden Transaktionskontext und die Fehlerbehandlung.

## 6. Implementierung nachverfolgen und Grenzen dokumentieren

```sh
npm run check:traceability
node -e "const m=require('./docs/audit/traceability.json'); console.log([...m.requirements,...m.rules].filter(r=>['ILAC-01','COV-PSD'].includes(r.id)))"
npm test -- tests/metrology/decisionRule.test.ts tests/schemas/schematronReference.test.ts
```

Die [Matrix v1](traceability.json) ordnet stabilen IDs konkrete Anforderungen,
Deklarationen im Quellcode und benannte Tests zu. `full` gilt ausschließlich
für das beschriebene Verhalten. Bei `partial` und `unsupported` sind die Grenzen
und zugehörigen Tests angegeben. Für jede der 98 Regeln lassen sich Kontext,
Prädikat, Rolle und aktive Saxon/C-Fälle mit und ohne Befund prüfen.
Ein Informationsbefund kann bei gültigen Daten erwartet sein. Die vollständige
Prüfung verlangt alle 603 Referenzfälle und jeden verknüpften Test. Die
Zuordnung belegt weder die inhaltliche Vollständigkeit der Tests noch eine
vollständige Normkonformität. Implementierungsübergreifende Vergleiche gehören
zu [DCCConformanceTests](https://github.com/Vanaheimr/DCCConformanceTests).

Revision, Lockfile, Werkzeugversionen, Originalbytes, Richtlinie, Nachweis der
Schlüsselberechtigung, Parameter, Protokolle und Ausgaben gemeinsam archivieren.
Das Archiv unabhängig schützen. Die einzelnen Berichtsdateien enthalten keine eingebettete Signatur. Vollständige
Nachweise können vertrauliche Zertifikatsdaten enthalten. Standardmäßig gelten
32 MiB für die Eingabe und insgesamt 16 MiB für die vollständigen Byte-Nachweise.
Bei Überschreitung ist die Prüfung unvollständig. Ein Schlüsselfingerabdruck
allein belegt weder Sperrstatus noch Signaturzeit, Akkreditierung des Labors
oder Eignung der vereinbarten Entscheidungsregel.
