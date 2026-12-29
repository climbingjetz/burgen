<script setup>
// Verwaltung: Datenbanken anlegen, umbenennen, ausblenden und wechseln.
import { ref } from 'vue'
import { datenbanken, aktiv, BURGEN, VORLAGEN, SYMBOLE, datenbankAnlegen, datenbankAendern, datenbankAusblenden, kurzstand } from '../datenbanken.js'
import { useDatenbankWechsel, wechselt } from '../composables/datenbankWechsel.js'
import { syncState, autoSync } from '../sync.js'
import { appVersion, appStand } from '../version.js'
import { toast } from '../composables/toast.js'

const { wechseln } = useDatenbankWechsel()

const info = (d) => {
  const k = kurzstand(d.id)
  if (!k) return 'auf diesem Gerät noch nicht geöffnet'
  const teile = [`${k.anzahl} ${k.anzahl === 1 ? 'Eintrag' : 'Einträge'}`]
  if (k.offen && syncState.verbunden) teile.push(`⏳ ${k.offen} noch nicht in der Cloud`)
  return teile.join(' · ')
}

// ---------- Anlegen ----------
const neu = ref({ name: '', symbol: SYMBOLE[0], vorlage: 'bauwerke' })
const fehler = ref('')
function anlegen() {
  fehler.value = ''
  try {
    const id = datenbankAnlegen(neu.value)
    toast(`„${neu.value.name.trim()}“ angelegt ✓`)
    neu.value = { name: '', symbol: SYMBOLE[0], vorlage: 'bauwerke' }
    autoSync() // legt den Ordner in Drive an, damit die Datenbank auch auf den anderen Geräten erscheint
    return id
  } catch (e) {
    fehler.value = e.message
  }
}

// ---------- Umbenennen ----------
const bearbeitet = ref(null)
const aendern = (d) => (bearbeitet.value = { id: d.id, name: d.name, symbol: d.symbol })
function sichern() {
  try {
    datenbankAendern(bearbeitet.value.id, bearbeitet.value)
    bearbeitet.value = null
    toast('Gespeichert ✓')
    autoSync()
  } catch (e) {
    alert(e.message)
  }
}
const symbole = (s) => (SYMBOLE.includes(s) ? SYMBOLE : [s, ...SYMBOLE])
const zeit = (iso) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <div class="page">
    <div class="page-head"><h1>⚙ Verwaltung</h1></div>

    <section class="card">
      <h2>Datenbanken</h2>
      <ul class="status-liste">
        <li v-for="d in datenbanken" :key="d.id">
          <form v-if="bearbeitet?.id === d.id" class="row db-form" @submit.prevent="sichern">
            <select v-model="bearbeitet.symbol" aria-label="Symbol"><option v-for="s in symbole(d.symbol)" :key="s">{{ s }}</option></select>
            <input v-model="bearbeitet.name" maxlength="40" aria-label="Name der Datenbank" />
            <button class="btn small primary" type="submit">Speichern</button>
            <button class="btn small" type="button" @click="bearbeitet = null">Abbrechen</button>
          </form>
          <template v-else>
            <span class="status-name">
              {{ d.symbol }} <strong>{{ d.name }}</strong><br />
              <span class="hint">{{ info(d) }}<template v-if="d.ausgeblendet"> · ausgeblendet</template></span>
            </span>
            <span v-if="d.id === aktiv.id" class="ampel gruen">✓ geöffnet</span>
            <button v-else class="btn small primary" :disabled="wechselt" @click="wechseln(d.id, '/')">Öffnen</button>
            <button v-if="d.id !== BURGEN" class="btn small" :disabled="wechselt" @click="wechseln(d.id, '/felder')">Eigene Felder</button>
            <button v-if="d.id !== BURGEN" class="btn small" @click="aendern(d)">Umbenennen</button>
            <button v-if="d.id !== aktiv.id" class="btn small" @click="datenbankAusblenden(d.id, !d.ausgeblendet)">{{ d.ausgeblendet ? 'Einblenden' : 'Ausblenden' }}</button>
          </template>
        </li>
      </ul>
      <p class="hint">
        Jede Datenbank hat eigene Einträge, Kataloge, einen eigenen Papierkorb, eigene Sicherungen und einen eigenen Ordner in Google Drive.
        Abgeglichen wird immer die geöffnete Datenbank. „Ausblenden“ nimmt eine Datenbank nur auf diesem Gerät aus der Auswahl, gelöscht wird nichts.
      </p>
    </section>

    <section class="card">
      <h2>Neue Datenbank</h2>
      <form @submit.prevent="anlegen">
        <div class="row db-form">
          <select v-model="neu.symbol" aria-label="Symbol"><option v-for="s in SYMBOLE" :key="s">{{ s }}</option></select>
          <input v-model="neu.name" maxlength="40" placeholder="Name, z. B. Leuchttürme" aria-label="Name der neuen Datenbank" />
        </div>
        <label class="field">
          <span>Auswahllisten zu Beginn</span>
          <select v-model="neu.vorlage"><option v-for="v in VORLAGEN" :key="v.key" :value="v.key">{{ v.label }}</option></select>
        </label>
        <p v-if="fehler" class="fehler">{{ fehler }}</p>
        <button class="btn primary" type="submit">+ Datenbank anlegen</button>
      </form>
      <p class="hint">
        Die neue Datenbank enthält noch keine Einträge und hat dieselben Standardfelder wie die anderen. Unter „Eigene Felder“ kannst du weitere hinzufügen. Die Auswahllisten lassen sich danach unter „Kataloge“ anpassen.
        Nach dem Abgleich erscheint sie auch auf deinen anderen Geräten.
      </p>
    </section>

    <section class="card">
      <h2>App</h2>
      <p>Version <strong>{{ appVersion }}</strong><template v-if="appStand"> vom {{ zeit(appStand) }}</template></p>
    </section>
  </div>
</template>
