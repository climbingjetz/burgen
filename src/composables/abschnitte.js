// Auf-/Zugeklappte Bereiche im Formular. Gilt für alle Burgen und wird je Gerät gemerkt.
import { reactive } from 'vue'

function laden() {
  try {
    return JSON.parse(localStorage.getItem('abschnitte.offen')) || {}
  } catch {
    return {}
  }
}
const offen = reactive({ Identifikation: true, ...laden() }) // beim ersten Mal ist nur die Identifikation offen
const merken = () => localStorage.setItem('abschnitte.offen', JSON.stringify(offen))

export const istOffen = (titel) => !!offen[titel]
export function abschnittSetzen(titel, auf) {
  offen[titel] = auf
  merken()
}
export function alleAbschnitte(titel, auf) {
  for (const t of titel) offen[t] = auf
  merken()
}
