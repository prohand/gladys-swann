// -----------------------------------------------------------------------------
// User-facing texts produced by the code (action messages, widget content,
// connection status): multi-language objects, picked by the Gladys core in the
// user's language (English fallback).
// -----------------------------------------------------------------------------

export const TEXTS = {
  notConfigured: {
    en: 'Enter the address of your Swann recorder or camera.',
    fr: "Saisissez l'adresse de votre enregistreur ou caméra Swann.",
    de: 'Geben Sie die Adresse Ihres Swann-Rekorders oder Ihrer Kamera ein.',
    es: 'Introduzca la dirección de su grabador o cámara Swann.',
  },
  unreachable: {
    en: 'No camera answers: check the address, the ports and the credentials.',
    fr: 'Aucune caméra ne répond : vérifiez l’adresse, les ports et les identifiants.',
    de: 'Keine Kamera antwortet: Prüfen Sie Adresse, Ports und Zugangsdaten.',
    es: 'Ninguna cámara responde: compruebe la dirección, los puertos y las credenciales.',
  },
  initFailed: {
    en: 'Initialization failed, check the integration logs.',
    fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
    de: 'Initialisierung fehlgeschlagen, prüfen Sie die Logs der Integration.',
    es: 'La inicialización falló, consulte los registros de la integración.',
  },
  camerasOnline: {
    en: 'Cameras online',
    fr: 'Caméras en ligne',
    de: 'Kameras online',
    es: 'Cámaras en línea',
  },
  motionNow: {
    en: 'Motion now',
    fr: 'Mouvement en cours',
    de: 'Bewegung jetzt',
    es: 'Movimiento ahora',
  },
  online: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
  offline: { en: 'Offline', fr: 'Hors ligne', de: 'Offline', es: 'Sin conexión' },
  unknown: { en: 'Checking…', fr: 'Vérification…', de: 'Prüfung…', es: 'Comprobando…' },
  motion: { en: 'Motion', fr: 'Mouvement', de: 'Bewegung', es: 'Movimiento' },
  refresh: {
    en: 'Refresh images',
    fr: 'Rafraîchir les images',
    de: 'Bilder aktualisieren',
    es: 'Actualizar imágenes',
  },
  noImage: {
    en: 'No image received yet.',
    fr: 'Aucune image reçue pour le moment.',
    de: 'Noch kein Bild empfangen.',
    es: 'Aún no se ha recibido ninguna imagen.',
  },
  lastImage: {
    en: 'Last image',
    fr: 'Dernière image',
    de: 'Letztes Bild',
    es: 'Última imagen',
  },
};

/** "3 of 4 cameras answered." in the four languages. */
export function refreshedMessage(online, total) {
  return {
    en: `${online} of ${total} cameras answered.`,
    fr: `${online} caméra(s) sur ${total} ont répondu.`,
    de: `${online} von ${total} Kameras haben geantwortet.`,
    es: `${online} de ${total} cámaras respondieron.`,
  };
}

/** Result of the "Test the connection" action. */
export function connectionReport({ recorder, snapshotError }) {
  const info = recorder.info;
  const model = info ? [info.manufacturer, info.model].filter(Boolean).join(' ') : '';
  const channels = recorder.channelCount;
  const parts = {
    en: [],
    fr: [],
    de: [],
    es: [],
  };
  if (recorder.onvifAvailable) {
    parts.en.push(`ONVIF OK${model ? ` (${model})` : ''}, ${channels} channel(s).`);
    parts.fr.push(`ONVIF OK${model ? ` (${model})` : ''}, ${channels} canal(aux).`);
    parts.de.push(`ONVIF OK${model ? ` (${model})` : ''}, ${channels} Kanal/Kanäle.`);
    parts.es.push(`ONVIF OK${model ? ` (${model})` : ''}, ${channels} canal(es).`);
  } else {
    const reason = recorder.onvifError?.message ?? '';
    parts.en.push(`ONVIF unavailable (${reason}): no motion events.`);
    parts.fr.push(`ONVIF indisponible (${reason}) : pas d'événements de mouvement.`);
    parts.de.push(`ONVIF nicht verfügbar (${reason}): keine Bewegungsereignisse.`);
    parts.es.push(`ONVIF no disponible (${reason}): sin eventos de movimiento.`);
  }
  if (snapshotError) {
    parts.en.push(`Channel 1 image failed: ${snapshotError}.`);
    parts.fr.push(`Image du canal 1 en échec : ${snapshotError}.`);
    parts.de.push(`Bild von Kanal 1 fehlgeschlagen: ${snapshotError}.`);
    parts.es.push(`Error en la imagen del canal 1: ${snapshotError}.`);
  } else {
    parts.en.push('Channel 1 image received.');
    parts.fr.push('Image du canal 1 reçue.');
    parts.de.push('Bild von Kanal 1 empfangen.');
    parts.es.push('Imagen del canal 1 recibida.');
  }
  return Object.fromEntries(Object.entries(parts).map(([lang, list]) => [lang, list.join(' ')]));
}
