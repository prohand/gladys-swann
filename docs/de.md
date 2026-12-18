# Swann

Fügen Sie Gladys die Kameras Ihres Swann-Rekorders (NVR oder DVR) oder eine Swann-IP-Kamera hinzu: ein Bild jeder Kamera, Bewegungserkennung und Alarme, wenn eine Kamera nicht mehr antwortet.

Die Integration spricht **direkt mit Ihrem Rekorder im Heimnetz** (RTSP für die Bilder, ONVIF für die Bewegung). Sie nutzt weder die Swann-Cloud noch die App Swann Security: Nichts verlässt Ihr Zuhause.

## Bevor Sie beginnen

- Geben Sie dem Rekorder eine **feste IP-Adresse** (DHCP-Reservierung im Router).
- Notieren Sie **Benutzername und Passwort** des Rekorders (dieselben wie in der Swann-App oder im Rekordermenü).
- Für die Bewegungserkennung aktivieren Sie **ONVIF** in den Netzwerkeinstellungen des Rekorders und die Bewegungserkennung an den gewünschten Kameras. Notieren Sie den ONVIF-Port (oft 80 oder 8000).

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Swann** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container startet: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

| Feld                    | Zweck                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| Adresse des Rekorders   | IP oder Hostname des Rekorders oder der Kamera, z. B. `192.168.1.50`.                               |
| Benutzername, Passwort  | Die des Rekorders.                                                                                  |
| Anzahl der Kameras      | `0`: Erkennung über ONVIF (1 Kamera, wenn ONVIF nicht antwortet). Sonst die hinzuzufügenden Kanäle. |
| Bewegungserkennung      | Empfängt die ONVIF-Bewegungsereignisse des Rekorders.                                               |
| ONVIF-Port              | In den Netzwerkeinstellungen des Rekorders angegeben.                                               |
| RTSP-Port und -Pfad     | `554` und `/ch{channel2}/1` (Substream, leicht) passen zu den meisten Swann-Rekordern.              |
| Snapshot-URL (optional) | HTTP-Adresse eines JPEG-Bildes, wird statt RTSP verwendet, wenn ausgefüllt.                         |
| Bildaktualisierung      | Sekunden zwischen zwei Bildern jeder Kamera (mindestens 60).                                        |

In den Pfaden ist `{channel}` die Kanalnummer (1, 2…), `{channel2}` dieselbe zweistellig (01, 02…) und `{host}` die Adresse des Rekorders. Für den Hauptstream verwenden Sie `/ch{channel2}/0`.

Speichern Sie und klicken Sie auf **Verbindung testen**: Die Meldung zeigt, ob ONVIF antwortet (Modell, Anzahl der Kanäle) und ob das Bild von Kanal 1 ankommt.

## Verwendung

Jeder Kanal wird zu einer Kamera im Reiter **Erkennung** der Integration (`Swann CH1`, `Swann CH2`…). Fügen Sie die gewünschten hinzu und benennen Sie sie um: Ihre Kennung hängt nicht vom Namen ab.

Jede Kamera hat:

- ein **Bild**, aktualisiert im gewählten Intervall, bei jeder Bewegung und auf Anfrage (Live-Ansicht im Dashboard, „Zeig mir die Kamera“ im Chat);
- einen **Bewegungssensor** (0/1), gespeist von ONVIF, mit Verlauf.

## Szenen und Dashboards

### Auslöser

- **Bewegung erkannt**: Eine Kamera hat eine Bewegung erkannt (ein Ereignis pro Erkennung). Filter: die Kamera. Variablen: `camera_name` (Kameraname) und `channel` (Kanalnummer).
- **Kamera online / offline**: Eine Kamera antwortet nicht mehr oder wieder. Filter: die Kamera, der neue Zustand (`online` / `offline`). Variablen: `status`, `camera_name`, `channel`.

Beispiel: „Bewegung erkannt im Garten“ → Gladys-Aktion „Kamerabild senden“, um das Bild vom Moment der Bewegung zu erhalten.

### Aktionen

- **Schnappschuss aufnehmen**: nimmt ein aktuelles Bild einer Kamera auf und veröffentlicht es (praktisch vor „Kamerabild senden“). Ausgabe: `captured` (wahr/falsch).
- **Alle Kameras aktualisieren**: nimmt ein Bild jeder Kamera auf. Ausgaben: `online_count` und `offline_count`.

### Widget „Swann-Kameras“

Das Dashboard-Widget zeigt, wie viele Kameras online sind, laufende Bewegungen, das letzte Bild (der in seinen Einstellungen gewählten Kamera, sonst der letzten mit Bewegung), den Zustand jedes Kanals und eine Schaltfläche **Bilder aktualisieren**.

## Fehlerbehebung

- **Kein Bild**: Prüfen Sie Adresse, RTSP-Port und Zugangsdaten; versuchen Sie den Pfad `/ch{channel2}/0`. Manche Modelle liefern `/ch{channel}/0` (ohne führende Null).
- **Keine Bewegung**: ONVIF muss am Rekorder mit dem richtigen Port aktiviert und die Bewegungserkennung an der Kamera eingestellt sein. „Verbindung testen“ zeigt, ob ONVIF antwortet.
- **Eine Adressänderung** des Rekorders behält dieselben Kameras, wenn ONVIF seine Seriennummer liefert; ohne ONVIF werden neue Kameras angelegt.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-swann/issues).
