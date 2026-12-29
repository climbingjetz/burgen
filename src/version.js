// Erkennt, wenn eine neue Version der App bereitsteht.
// Am Handy wird die App oft nur aus dem Hintergrund geholt und nie neu geladen – dann liefe sonst tagelang die alte.
import { ref } from 'vue'

/* global __APP_STAND__, __APP_VERSION__ */
// Nummer aus package.json – bei jeder Veröffentlichung dort erhöhen
export const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__.replace(/\.0$/, '') : ''
export const appStand = typeof __APP_STAND__ === 'string' ? __APP_STAND__ : ''
export const neueVersion = ref(false)
export const neuLaden = () => location.reload()

export function starteVersionspruefung() {
  const sw = navigator.serviceWorker
  if (!sw) return
  // Beim allerersten Besuch übernimmt der Service Worker auch – das ist keine neue Version
  let hatte = !!sw.controller
  sw.addEventListener('controllerchange', () => {
    if (hatte) neueVersion.value = true
    hatte = true
  })
  const pruefen = async () => {
    if (document.hidden || !navigator.onLine) return
    try {
      await (await sw.getRegistration())?.update()
    } catch {
      /* kein Netz – beim nächsten Mal */
    }
  }
  document.addEventListener('visibilitychange', pruefen)
  setInterval(pruefen, 30 * 60000)
}

// Teile einer alten Version gibt es nach einer Aktualisierung nicht mehr – dann lässt sich eine Seite nicht öffnen.
// Einmal neu laden behebt das; die Sperre verhindert eine Endlosschleife.
export function seiteFehlt(fehler, ziel) {
  if (!/dynamically imported module|Importing a module script failed|module script/i.test(fehler?.message || '')) return
  neueVersion.value = true
  const letzte = Number(sessionStorage.getItem('version.neuGeladen') || 0)
  if (!navigator.onLine || Date.now() - letzte < 60000) return
  sessionStorage.setItem('version.neuGeladen', String(Date.now()))
  if (ziel) location.hash = '#' + ziel
  location.reload()
}
