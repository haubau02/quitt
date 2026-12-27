# Quitt

Umsatz − Storno − Personalgetränke − Essen, davon fix 8 %, ergibt das Soll pro Schicht.
Alternativ zählt eine Schicht nach Stunden mit fix 15 €. Beide Werte stehen oben in `calc.js` (`RATE`, `WAGE`).
Alles vom selben Tag wird zusammengerechnet und durch alle geteilt, die an dem Tag gearbeitet haben.
Am Monatsende trägt man die echten Auszahlungen ein. Die App gleicht so aus, dass alle prozentual gleich weit
von ihrem Soll weg sind.

Belege werden mit Tesseract.js (`vendor/`, Apache-2.0) direkt auf dem Gerät gelesen. Fotos werden weder verschickt noch gespeichert.
Welche Zeile zu welchem Feld gehört, steht in `receipt.js` unter `RULES`.

## Einrichten

1. Auf supabase.com ein kostenloses Projekt anlegen (Region Frankfurt).
2. Im SQL Editor den Inhalt von `supabase.sql` ausführen.
3. Projekt-URL und anon/publishable Key in `config.js` eintragen. Nie den service_role/secret Key.
4. Ein GitHub-Repository anlegen und den Inhalt dieses Ordners hochladen.
5. Dort unter Settings > Pages den Branch `main` veröffentlichen.
6. Die Seite öffnen, sofort das Team anlegen und den Einladungslink an die anderen schicken.

Der Einladungslink ist der Schlüssel zu euren Daten: nicht öffentlich posten und nicht ins Repository schreiben.
Ohne Werte in `config.js` läuft die App im Testmodus und speichert nur auf dem eigenen Gerät.

Tests: `perl .claude/serve.pl` starten, dann http://localhost:8765/tests/ öffnen.
