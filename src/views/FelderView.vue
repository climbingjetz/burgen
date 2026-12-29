<script setup>
// Eigene Felder der geöffneten Datenbank anlegen, umbenennen, sortieren und entfernen.
import { ref, computed } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { aktiv, istBurgen } from '../datenbanken.js'
import { FELDTYPEN, eigeneFelder, sichtbareFelder, feldAnlegen, feldUmbenennen, feldEntfernen, feldVerschieben, felderNeu } from '../eigeneFelder.js'
import { addKatalogEntry } from '../store.js'
import { useKatalog } from '../composables/useKatalog.js'
import { neuLadenAuf } from '../composables/datenbankWechsel.js'
import { autoSync } from '../sync.js'
import { toast } from '../composables/toast.js'

const { all, reload } = useKatalog()
const liste = computed(() => sichtbareFelder())
const entfernte = computed(() => eigeneFelder.filter((f) => f.weg))
const typName = (t) => FELDTYPEN.find((x) => x.key === t)?.label || t
const werte = (f) => all(f.key).filter((e) => e.aktiv).map((e) => e.wert).join(', ')

let geaendert = false
function tun(aktion) {
  try {
    aktion()
  } catch (e) {
    alert(e.message)
    return false
  }
  geaendert = true
  autoSync()
  return true
}

// ---------- Anlegen ----------
const neu = ref({ label: '', type: 'text', werte: '' })
const fehler = ref('')
const istAuswahl = computed(() => neu.value.type.startsWith('kat'))
async function anlegen() {
  fehler.value = ''
  const gesehen = new Set()
  const auswahl = neu.value.werte.split(/[\n,;]+/).map((w) => w.trim()).filter((w) => w && !gesehen.has(w.toLowerCase()) && gesehen.add(w.toLowerCase()))
  if (istAuswahl.value && !auswahl.length) return (fehler.value = 'Bitte mindestens einen Auswahlwert eingeben.')
  let key
  try {
    key = feldAnlegen(neu.value)
  } catch (e) {
    return (fehler.value = e.message)
  }
  geaendert = true
  if (istAuswahl.value) {
    for (const w of auswahl) await addKatalogEntry(key, w)
    await reload()
  }
  toast(`Feld „${neu.value.label.trim()}“ angelegt ✓`)
  neu.value = { label: '', type: 'text', werte: '' }
  autoSync()
}

function umbenennen(f, e) {
  if (e.target.value.trim() === f.label) return
  if (!tun(() => feldUmbenennen(f.key, e.target.value))) e.target.value = f.label
}
function entfernen(f) {
  if (confirm(`Feld „${f.label}“ entfernen? Eingetragene Werte bleiben gespeichert und erscheinen wieder, wenn du das Feld zurückholst.`)) tun(() => feldEntfernen(f.key, true))
}

// Formular, Listen und Exporte bauen sich beim Start aus den Feldern auf
onBeforeRouteLeave(async (to) => {
  if (!geaendert && !felderNeu.value) return
  await neuLadenAuf(to.fullPath)
  return new Promise(() => {}) // offen lassen: Bei false würde der Router nach "Zurück" die alte Seite wiederherstellen und das Neuladen abbrechen
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <router-link to="/verwaltung" class="btn small">← Verwaltung</router-link>
      <h1>Eigene Felder <small>{{ aktiv.name }}</small></h1>
    </div>

    <p v-if="istBurgen" class="card leer">Die Datenbank „Burgen“ hat feste Felder. Eigene Felder gibt es in allen anderen Datenbanken.</p>
    <template v-else>
      <section class="card">
        <h2>Felder</h2>
        <p v-if="!liste.length" class="hint">Noch keine eigenen Felder. Alle Standardfelder sind trotzdem da.</p>
        <ul v-else class="status-liste">
          <li v-for="(f, i) in liste" :key="f.key">
            <span class="nowrap">
              <button class="icon" :disabled="i === 0" title="nach oben" @click="tun(() => feldVerschieben(f.key, -1))">▲</button>
              <button class="icon" :disabled="i === liste.length - 1" title="nach unten" @click="tun(() => feldVerschieben(f.key, 1))">▼</button>
            </span>
            <span class="status-name">
              <input :value="f.label" maxlength="60" aria-label="Name des Felds" @change="umbenennen(f, $event)" />
              <span class="hint">{{ typName(f.type) }}<template v-if="f.type.startsWith('kat')">: {{ werte(f) }}</template></span>
            </span>
            <button class="btn small" @click="entfernen(f)">Entfernen</button>
          </li>
        </ul>
        <p class="hint">Die Felder stehen im Formular im Bereich „Eigene Felder“. Für die Feld-Erfassung am Handy lassen sie sich dort unter „⚙ Felder“ hinzufügen. Auswahlwerte änderst du unter „Kataloge“.</p>
      </section>

      <section class="card">
        <h2>Neues Feld</h2>
        <form class="feld-form" @submit.prevent="anlegen">
          <label class="field"><span>Name</span><input v-model="neu.label" maxlength="60" placeholder="z. B. Architekt" /></label>
          <label class="field"><span>Art</span>
            <select v-model="neu.type"><option v-for="t in FELDTYPEN" :key="t.key" :value="t.key">{{ t.label }}</option></select>
          </label>
          <label v-if="istAuswahl" class="field"><span>Auswahlwerte, durch Komma oder Zeile getrennt</span><textarea v-model="neu.werte" rows="3" placeholder="z. B. Barock, Gotik, Romanik"></textarea></label>
          <p v-if="fehler" class="fehler">{{ fehler }}</p>
          <button class="btn primary" type="submit">+ Feld anlegen</button>
        </form>
        <p class="hint">Die Art lässt sich später nicht ändern, damit eingetragene Werte lesbar bleiben.</p>
      </section>

      <section v-if="entfernte.length" class="card">
        <h2>Entfernte Felder</h2>
        <ul class="status-liste">
          <li v-for="f in entfernte" :key="f.key">
            <span class="status-name">{{ f.label }} <span class="hint">{{ typName(f.type) }}</span></span>
            <button class="btn small" @click="tun(() => feldEntfernen(f.key, false))">↩ Zurückholen</button>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
