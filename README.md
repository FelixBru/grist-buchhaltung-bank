# Grist Buchhaltung Bank

Ein Custom Widget, mit dem man Bankbuchungen per Tastatur kontiert:
Gegenkonto tippen → `Enter` → nächste Transaktion.

```
27.11.2026  Rechnungsnr. [K2611-03  ]  (o) Prüfen  (o) Checked      1 / 148 offen
-89,99 €    Basislastschrift Ihr Auftrag 434041119909 vom 24.11.2026 …
Gegenkonto  [1 AUS Ges|                          ]  Notiz [               ]
```

## Bedienung

| Taste | Wirkung |
|---|---|
| Tippen im Gegenkonto | Konten filtern (Nummer und Name, Groß/Klein und Umlaute egal) |
| `↑` / `↓` | in der Vorschlagsliste wählen (`↓` im leeren Feld zeigt die meistgenutzten Konten) |
| `Enter` | Gegenkonto und Rechnungsnummer speichern, zur nächsten Transaktion springen |
| `⇧ Enter` | dasselbe, aber zur vorherigen Transaktion springen |
| `Tab` / `⇧ Tab` | reihum Gegenkonto → Rechnungsnummer → Notiz → Gegenkonto (übernimmt im Gegenkonto den markierten Vorschlag) |
| `Esc` | Liste schließen, beim zweiten Mal Eingabe verwerfen |
| `⌃ P` | Prüfen an/aus (Windows/Linux: `Strg Alt P`) |
| `⌃ C` | Checked an/aus (Windows/Linux: `Strg Alt C`) |
| Klick auf Prüfen / Checked | wird sofort gespeichert |

**Hinterlegtes Gegenkonto**

Hat eine Transaktion schon genau ein Gegenkonto, steht es im Feld Gegenkonto – markiert, sodass Tippen es direkt ersetzt. `Enter` ohne Änderung springt einfach weiter, ein anderes Konto auswählen und `Enter` ändert es.

**Was beim Speichern passiert**

- Transaktion hat nur den Bank-Split → neuer Split mit Transaktion und Konto. Den Betrag setzt die Trigger-Formel in `Splits.Betrag`.
- Transaktion hat genau einen Gegen-Split → dessen Konto wird geändert und der Betrag so neu berechnet, dass die Transaktion ausgeglichen ist (gleiche Rechnung wie die Trigger-Formel, wichtig bei Wechsel z. B. von Aufwand zu Erlös).
- Mehrere Gegen-Splits → Feld gesperrt, bitte in der Splits-Tabelle bearbeiten.
- Leeres Feld → Gegenkonto bleibt unverändert, es wird nichts gelöscht.
- Rechnungsnummer und Notiz werden mit `Enter`/`⇧ Enter` zusammen mit dem Gegenkonto gespeichert.
- Alles, was zu einer Buchung gehört, wird in **einem** Schritt geschrieben (ein `⌘Z` in Grist macht genau eine Buchung rückgängig).
- Wählst du in Grist eine andere Transaktion oder klickst aus dem Widget heraus, werden ungespeicherte Eingaben automatisch gesichert (ein halb getipptes, unbekanntes Konto wird dabei ignoriert).

## 1. Auf GitHub veröffentlichen

1. Neues Repository anlegen, z. B. `grist-buchhaltung-bank` (GitHub erlaubt keine Leerzeichen im Repo-Namen), und `index.html`, `style.css`, `widget.js` (und diese README) hochladen.
2. *Settings → Pages*: Source „Deploy from a branch“, Branch `main`, Ordner `/ (root)` → Save.
3. Nach ca. einer Minute ist das Widget erreichbar unter
   `https://<dein-github-name>.github.io/grist-buchhaltung-bank/`

   Wird die Adresse direkt im Browser geöffnet, erscheint nur der Hinweis „Dieses Widget läuft nur in Grist“ – das ist richtig so.

Das Repository enthält keine Daten; das Widget liest und schreibt ausschließlich über die Verbindung zu deinem Grist-Dokument im Browser. Die Grist-Plugin-API wird von deinem eigenen Grist-Server geladen (`/grist-plugin-api.js`), nur ersatzweise von docs.getgrist.com.

## 2. In Grist einbinden

1. Auf der Seite **Bankkonto** *Neu hinzufügen → Widget zur Seite hinzufügen*: Widget **Benutzerdefiniert**, Daten **Transactions**.
2. Im rechten Panel bei *Benutzerdefiniert* → *URL eingeben* die GitHub-Pages-Adresse eintragen.
3. Den angefragten Zugriff auf das **ganze Dokument** („full access“) erlauben – nötig, um in `Splits` zu schreiben.
4. **Spalten zuordnen** (rechtes Panel, Abschnitt Spalten):

   | Feld im Widget | Spalte in Transactions |
   |---|---|
   | Datum | `Datum` |
   | Rechnungsnummer | `Rechnungsnummer` |
   | Betrag | `Betrag` |
   | Prüfen | `Prufen` |
   | Checked | `Checked` |
   | Buchungstext | `Beschreibung` |
   | Notiz | `Notiz` (optional – ohne Zuordnung ist das Feld gesperrt) |
   | Splits (Referenzliste) | `Splits` (optional, empfohlen – schneller) |
   | Bank-Split-ID | `bank_split_id` (optional, empfohlen – schneller) |
   | Offen (Enter-Reihenfolge) | `Incomplete` (optional, **empfohlen** – siehe Schritt 5) |
   | Gegenkonto (Anzeige) | `Gegenkonto` (optional, empfohlen – schneller) |

   Die optionalen Felder beschleunigen das Widget. Ohne sie liest es die Splits-Tabelle direkt (Bank-Split über `is_bank_split`).

5. **Sortieren & Filtern** des Widgets: **keinen Filter** setzen, nur dieselbe Sortierung wie in der Transactions-Tabelle.
   Das Widget bekommt so alle Transaktionen und kann jedem Klick in der Tabelle folgen – auch zu fertigen Buchungen, deren Gegenkonto du ändern willst. Welche Buchungen offen sind, entscheidet das Widget selbst über die Zuordnung **Offen → `Incomplete`**: `Enter`/`⇧ Enter` springen nur zu offenen Buchungen, „x / y offen“ zählt nur diese.

   > Wichtig: Steht im Widget selbst ein Grist-Filter (z. B. „Incomplete“), bekommt es fertige Buchungen gar nicht. Ein Klick darauf in der Tabelle kann das Widget dann nicht anzeigen – es bleibt bei der vorherigen Buchung stehen, und eine Eingabe würde dort gespeichert.

### Verknüpfung

- **Widget ↔ Transactions-Tabelle (beidseitig):**
  bei der Tabelle unter *Daten → Select by* das Widget wählen, beim Widget unter *Daten → Select by* die Tabelle. Grist erlaubt diesen Kreis, weil beide dieselbe Tabelle zeigen. Klick in der Tabelle → Widget zeigt die Transaktion; `Enter` im Widget → Tabellencursor wandert mit.
  Die Tabelle darf gefiltert sein (z. B. „Incomplete“), das Widget nicht.
- **Splits-Tabelle:** *Select by* → das Widget (oder die Transactions-Tabelle), Verknüpfung über die Spalte `Transaction`.
- Beliebige weitere Widgets (Karte, Belegvorschau …) lassen sich genauso an das Widget hängen.

### Einstellungen (nur falls sich Namen ändern)

Im Widget-Menü *Konfiguration öffnen* lassen sich die Tabellen- und Spalten-IDs für `Splits` und `Accounts` anpassen. Voreingestellt:

| Einstellung | Standard |
|---|---|
| Transaktionen: Tabelle | `Transactions` |
| Splits: Tabelle / Transaktion / Konto / Betrag / Betrag mit Vorzeichen / ist Bank-Split | `Splits` / `Transaction` / `Account` / `Betrag` / `Signed_Betrag` / `is_bank_split` |
| Konten: Tabelle / Anzeigename / schreibgeschützt / Vorzeichen / Splits | `Accounts` / `Kompletter_Name` / `Schreibgeschutzt` / `Sign` / `Splits` |

Schreibgeschützte Konten erscheinen nicht in der Auswahl. Die Liste ist nach Treffergüte und dann nach Häufigkeit der Nutzung sortiert.

### Fehlersuche

*Konfiguration öffnen → Fehlersuche → Diagnose-Infos im Widget anzeigen* blendet unter den Feldern ein, was das Widget über die aktuelle Transaktion weiß: Zuordnungen, Rohwerte der Split-Spalten, gefundene Splits mit Konto und Bank-Kennzeichen, erkanntes Gegenkonto. Ein Screenshot davon zeigt schnell, wo es hakt.

Zur Sicherheit ändert das Widget ein Gegenkonto nur, wenn es den Bank-Split sicher erkannt hat.

### Geschwindigkeit

Mit `Enter` prüft das Widget die Eingabe sofort und springt dann gleich zur nächsten Buchung; das Speichern läuft parallel. Schlägt es auf dem Server fehl, bleibt oben eine rote Meldung mit Datum, Betrag und Buchungstext der betroffenen Buchung stehen.
Am schnellsten ist es, wenn **Splits (Referenzliste)**, **Bank-Split-ID** und **Gegenkonto (Anzeige)** zugeordnet sind – dann muss das Widget beim Speichern nichts nachladen. Ein Filter beim Widget (z. B. „Incomplete“) verringert außerdem die Datenmenge, die Grist bei jeder Änderung an das Widget schickt.

## Bekannte Grenzen

- **Erster Klick:** Ein eingebettetes Widget darf sich nach dem Laden der Seite oder nach einem Klick in Grist nicht selbst den Tastaturfokus holen (Browser-Schutz). Einmal ins Widget klicken – danach bleibt der Fokus beim Durcharbeiten im Feld Gegenkonto.
- **Rückgängig:** `⌘Z` wirkt nicht, solange der Fokus im Widget ist. Kurz in eine Grist-Tabelle klicken, dann `⌘Z`.
- **Beidseitige Verknüpfung** braucht eine Grist-Version ab etwa Ende 2023.
