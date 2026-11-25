# Prüfprotokoll DGUV V3

Ortsveränderliche elektrische Geräte nach DGUV Vorschrift 3 prüfen und dokumentieren. Messwerte eingeben, die Grenzwerte nach DIN EN 50699 werden passend zu Schutzklasse und Leitungslänge geprüft.

**Live:** https://mechatronik-dev.de/pruefprotokoll/ (Teil von [MechatronikerDev](https://mechatronik-dev.de))

## Was es kann

- **Messungen mit Grenzwertprüfung:** Schutzleiterwiderstand R(PE), Isolationswiderstand R(ISO), Schutzleiterstrom I(PE), Berührungsstrom I(B)
- **Grenzwerte nach DIN EN 50699**, abhängig von Schutzklasse I, II oder III und von der Leitungslänge
- **Sicht- und Funktionsprüfung** als Checkliste
- **Druckfertiges Protokoll** und **Historie pro Gerät**
- **QR-Plakette** für jedes Gerät, damit man am Gerät sofort die letzte Prüfung sieht
- **Nächste Prüfung** wird automatisch aus dem Prüfintervall berechnet
- **Team:** Prüfen darf nur, wer das Recht „Prüfen“ hat. Ohne Anmeldung gibt es einen Demo-Modus

## Nachvollziehbar und fälschungssicher

- Der **Server bewertet verbindlich**. Die Bewertung im Browser ist nur die Vorschau.
- Abgeschlossene Protokolle **lassen sich nicht mehr ändern**.
- Geräte werden **ausgesondert statt gelöscht**, damit die Prüfhistorie erhalten bleibt.

## Aufbau

Reines HTML, CSS und JavaScript, keine Frameworks.

```
index.html       Seite
app.js           Oberfläche, Grenzwerte, Protokoll
style.css        Design
qrcode.min.js    QR-Codes für die Plaketten
```

Das Backend (Python, SQLite) liegt im Repo [wartungsplaner](https://github.com/Tobias-Hauser/wartungsplaner) unter `server/server.py` (Endpunkte `/pruef/...`). Wartungsplaner und Prüfprotokoll teilen sich Konto, Team und Geräteverzeichnis.

---

Entwickelt von **Tobias Hauser**, Mechatroniker (IHK) und Elektrofachkraft aus Freiburg, mit KI-Unterstützung.
Hilfsmittel ohne Gewähr. Die Prüfung selbst muss eine Elektrofachkraft durchführen.
