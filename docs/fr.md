# Swann

Ajoutez à Gladys les caméras de votre enregistreur Swann (NVR ou DVR) ou une caméra IP Swann : images de chaque caméra, détection de mouvement, alertes quand une caméra ne répond plus.

L'intégration dialogue **directement avec votre enregistreur sur le réseau de la maison** (RTSP pour les images, ONVIF pour les mouvements). Elle ne passe pas par le cloud Swann ni par l'application Swann Security : rien ne sort de chez vous.

## Avant de commencer

- Donnez une **adresse IP fixe** à l'enregistreur (réservation DHCP dans votre box).
- Notez l'**identifiant et le mot de passe** de l'enregistreur (les mêmes que dans l'application Swann ou le menu de l'enregistreur).
- Pour la détection de mouvement, activez **ONVIF** dans les réglages réseau de l'enregistreur, et la détection de mouvement sur les caméras voulues. Notez le port ONVIF (souvent 80 ou 8000).

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Swann** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

| Champ                         | Rôle                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Adresse de l'enregistreur     | IP ou nom d'hôte de l'enregistreur ou de la caméra, par exemple `192.168.1.50`.                            |
| Identifiant, mot de passe     | Ceux de l'enregistreur.                                                                                    |
| Nombre de caméras             | `0` : détection automatique par ONVIF (1 caméra si ONVIF ne répond pas). Sinon le nombre de canaux voulus. |
| Détection de mouvement        | Écoute les événements de mouvement ONVIF de l'enregistreur.                                                |
| Port ONVIF                    | Indiqué dans les réglages réseau de l'enregistreur.                                                        |
| Port et chemin RTSP           | `554` et `/ch{channel2}/1` (flux secondaire, léger) conviennent à la plupart des enregistreurs Swann.      |
| URL d'instantané (facultatif) | Adresse HTTP d'une image JPEG, utilisée à la place du RTSP si elle est remplie.                            |
| Rafraîchissement des images   | Secondes entre deux images de chaque caméra (60 minimum).                                                  |

Dans les chemins, `{channel}` est le numéro du canal (1, 2…), `{channel2}` le même sur deux chiffres (01, 02…) et `{host}` l'adresse de l'enregistreur. Pour le flux principal, mettez `/ch{channel2}/0`.

Enregistrez, puis cliquez sur **Tester la connexion** : le message indique si ONVIF répond (modèle, nombre de canaux) et si l'image du canal 1 arrive.

## Utilisation

Chaque canal devient une caméra dans l'onglet **Découverte** de l'intégration (`Swann CH1`, `Swann CH2`…). Ajoutez celles que vous voulez et renommez-les : leur identifiant ne dépend pas du nom.

Chaque caméra a :

- une **image**, rafraîchie à l'intervalle choisi, à chaque mouvement et à la demande (vue en direct du tableau de bord, « montre-moi la caméra » dans le chat) ;
- un capteur de **mouvement** (0/1), alimenté par ONVIF, avec historique.

## Scènes et tableaux de bord

### Déclencheurs

- **Mouvement détecté** : une caméra a détecté un mouvement (un seul événement par détection). Filtre : la caméra. Variables : `camera_name` (nom de la caméra) et `channel` (numéro du canal).
- **Caméra en ligne / hors ligne** : une caméra ne répond plus, ou répond de nouveau. Filtres : la caméra, le nouvel état (`online` / `offline`). Variables : `status`, `camera_name`, `channel`.

Exemple : « Mouvement détecté sur Jardin » → action Gladys « Envoyer l'image d'une caméra » pour recevoir l'image prise au moment du mouvement.

### Actions

- **Prendre un instantané** : capture une image récente d'une caméra et la publie (pratique avant « Envoyer l'image d'une caméra »). Sortie : `captured` (vrai/faux).
- **Rafraîchir toutes les caméras** : capture une image de chaque caméra. Sorties : `online_count` et `offline_count`.

### Widget « Caméras Swann »

Le widget du tableau de bord montre le nombre de caméras en ligne, les mouvements en cours, la dernière image (de la caméra choisie dans ses réglages, sinon de la dernière qui a vu un mouvement), l'état de chaque canal, et un bouton **Rafraîchir les images**.

## Dépannage

- **Aucune image** : vérifiez l'adresse, le port RTSP et les identifiants ; essayez le chemin `/ch{channel2}/0`. Certains modèles servent `/ch{channel}/0` (sans zéro).
- **Pas de mouvement** : ONVIF doit être activé sur l'enregistreur, avec le bon port, et la détection de mouvement réglée sur la caméra. « Tester la connexion » indique si ONVIF répond.
- **Changer l'adresse** de l'enregistreur garde les mêmes caméras quand ONVIF donne son numéro de série ; sans ONVIF, de nouvelles caméras sont créées.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-swann/issues).
