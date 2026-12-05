# Grist Buchhaltung Bank

Ein Custom Widget, mit dem man Bankbuchungen per Tastatur kontiert:
Gegenkonto tippen → `Enter` → nächste Transaktion.

```
27.11.2026   Rechnungsnr. [K2611-03     ]                1 / 148 offen
-89,99 €     (o) Prüfen   (o) Checked
Basislastschrift Ihr Auftrag 434041119909 vom 24.11.2026 …
Gegenkonto   [1 AUS Ges|                                          ]
```

## Bedienung

| Taste | Wirkung |
|---|---|
| Tippen im Gegenkonto | Konten filtern (Nummer und Name, Groß/Klein und Umlaute egal) |
| `↑` / `↓` | in der Vorschlagsliste wählen (`↓` im leeren Feld zeigt die meistgenutzten Konten) |
| `Enter` | Gegenkonto und Rechnungsnummer speichern, zur nächsten Transaktion springen |
| `Tab` / `⇧ Tab` | zwischen Gegenkonto und Rechnungsnummer wechseln (übernimmt den markierten Vorschlag) |
| `Esc` | Liste schließen, beim zweiten Mal Eingabe verwerfen |
| Klick auf Prüfen / Checked | wird sofort gespeichert |

**Was beim Speichern passiert**

- Transaktion hat nur den Bank-Split → neuer Split mit Transaktion und Konto. Den Betrag setzt die Trigger-Formel in `Splits.Betrag`.
- Transaktion hat genau einen Gegen-Split → dessen Konto wird geändert und der Betrag so neu berechnet, dass die Transaktion ausgeglichen ist (gleiche Rechnung wie die Trigger-Formel, wichtig bei Wechsel z. B. von Aufwand zu Erlös).
- Mehrere Gegen-Splits → Feld gesperrt, bitte in der Splits-Tabelle bearbeiten.
- Leeres Feld → Gegenkonto bleibt unverändert, es wird nichts gelöscht.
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
   | Splits (Referenzliste) | `Splits` |
   | Bank-Split-ID | `bank_split_id` |
   | Gegenkonto (Anzeige) | `Gegenkonto` |

5. **Sortieren & Filtern** des Widgets: Filter auf `Incomplete = true` und dieselbe Sortierung wie in der Transactions-Tabelle. Die Reihenfolge hier bestimmt, wohin `Enter` springt; „x / y offen“ zählt diese Liste.

### Verknüpfung

- **Widget ↔ Transactions-Tabelle (beidseitig):**
  bei der Tabelle unter *Daten → Select by* das Widget wählen, beim Widget unter *Daten → Select by* die Tabelle. Grist erlaubt diesen Kreis, weil beide dieselbe Tabelle zeigen. Klick in der Tabelle → Widget zeigt die Transaktion; `Enter` im Widget → Tabellencursor wandert mit.
  Tipp: In beiden Widgets denselben Filter verwenden.
- **Splits-Tabelle:** *Select by* → das Widget (oder die Transactions-Tabelle), Verknüpfung über die Spalte `Transaction`.
- Beliebige weitere Widgets (Karte, Belegvorschau …) lassen sich genauso an das Widget hängen.

### Einstellungen (nur falls sich Namen ändern)

Im Widget-Menü *Konfiguration öffnen* lassen sich die Tabellen- und Spalten-IDs für `Splits` und `Accounts` anpassen. Voreingestellt:

| Einstellung | Standard |
|---|---|
| Transaktionen: Tabelle | `Transactions` |
| Splits: Tabelle / Transaktion / Konto / Betrag / Betrag mit Vorzeichen | `Splits` / `Transaction` / `Account` / `Betrag` / `Signed_Betrag` |
| Konten: Tabelle / Anzeigename / schreibgeschützt / Vorzeichen / Splits | `Accounts` / `Kompletter_Name` / `Schreibgeschutzt` / `Sign` / `Splits` |

Schreibgeschützte Konten erscheinen nicht in der Auswahl. Die Liste ist nach Treffergüte und dann nach Häufigkeit der Nutzung sortiert.

## Bekannte Grenzen

- **Erster Klick:** Ein eingebettetes Widget darf sich nach dem Laden der Seite oder nach einem Klick in Grist nicht selbst den Tastaturfokus holen (Browser-Schutz). Einmal ins Widget klicken – danach bleibt der Fokus beim Durcharbeiten im Feld Gegenkonto.
- **Rückgängig:** `⌘Z` wirkt nicht, solange der Fokus im Widget ist. Kurz in eine Grist-Tabelle klicken, dann `⌘Z`.
- **Beidseitige Verknüpfung** braucht eine Grist-Version ab etwa Ende 2023.
