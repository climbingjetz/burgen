// Wechsel zu einer anderen Datenbank: offene Eingaben schützen, laufendes Schreiben abwarten, dann neu laden.
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { aktiv, aktivSetzen } from '../datenbanken.js'
import { syncState } from '../sync.js'

export const wechselt = ref(false)

// Mitten im Schreiben der Google-Tabelle nicht abbrechen. Bilder dürfen unterbrochen werden, sie laufen später weiter.
const schreibt = () => syncState.laeuft && (syncState.phase !== 'bilder' || /^Schreibe/.test(syncState.aktuell))
async function schreibenAbwarten() {
  for (let i = 0; i < 300 && schreibt(); i++) await new Promise((r) => setTimeout(r, 100))
}

// Seite auf dem angegebenen Pfad neu laden (nach Änderungen an den eigenen Feldern)
export async function neuLadenAuf(pfad) {
  await schreibenAbwarten()
  sessionStorage.setItem('datenbank.gewechselt', '1')
  history.replaceState(null, '', `#${pfad}`)
  location.reload()
}

export function useDatenbankWechsel() {
  const router = useRouter()

  async function wechseln(id, ziel) {
    if (wechselt.value) return
    const pfad = router.currentRoute.value.path
    const nach = ziel || (pfad.startsWith('/burg/') ? '/' : pfad) // eine Burg gibt es in der anderen Datenbank nicht
    if (id === aktiv.id) return router.push(nach)
    // (die Felder-Seite würde beim Verlassen selbst neu laden)
    // Seite verlassen, damit die Rückfrage bei ungespeicherten Eingaben kommt
    if (!['/', '/felder'].includes(pfad) && (await router.push('/'))) return
    wechselt.value = true
    await schreibenAbwarten()
    aktivSetzen(id)
    await neuLadenAuf(nach)
  }
  return { wechseln }
}
