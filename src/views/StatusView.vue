<script setup>
// Status-Übersicht: Liegt alles von diesem Gerät in der Cloud, und haben die anderen Geräte denselben Stand?
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { syncState, zaehleOffen, pruefeCloud, jetztHochladen } from '../sync.js'
import { WORT, aktiv } from '../datenbanken.js'
import { db } from '../db.js'
import { geraetName, setGeraetName } from '../geraete.js'
import { mb, vorZeit } from '../utils/format.js'
import { appStand, appVersion } from '../version.js'
import { toast } from '../composables/toast.js'

const anzahl = ref({ burgen: 0, bilder: 0, dateien: 0 })
const p = ref(null) // Ergebnis des Vergleichs mit der Cloud
const prueft = ref(false)
const fehler = ref('')
const online = ref(navigator.onLine)
const name = ref(geraetName())

const setOnline = () => (online.value = navigator.onLine)
onMounted(() => {
  window.addEventListener('online', setOnline)
  window.addEventListener('offline', setOnline)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', setOnline)
  window.removeEventListener('offline', setOnline)
})

async function zaehlen() {
  await zaehleOffen()
  const [burgen, bilder, dateien] = await Promise.all([db.burgen.count(), db.bilder.count(), db.dateien.filter((d) => !d.geloescht).count()])
  anzahl.value = { burgen, bilder, dateien }
}

async function pruefen(interaktiv) {
  if (prueft.value || syncState.laeuft || !syncState.verbunden || !navigator.onLine) return
  prueft.value = true
  fehler.value = ''
  try {
    p.value = (await pruefeCloud({ interaktiv })) || p.value
  } catch (e) {
    p.value = null
    if (interaktiv || !e.anmeldung) fehler.value = e.message
  } finally {
    prueft.value = false
  }
}

async function abgleichen() {
  fehler.value = ''
  try {
    await jetztHochladen() // danach prüft der Beobachter unten von selbst
  } catch (e) {
    fehler.value = e.message
  }
}

onMounted(async () => {
  await zaehlen()
  pruefen(false)
})
watch(() => syncState.laeuft, async (l) => {
  if (l) return
  await zaehlen()
  pruefen(false)
})
// Wird während der Anzeige etwas geändert oder übertragen, gilt das alte Prüfergebnis nicht mehr
watch(() => syncState.offen, (n) => n && (p.value = null))

const cloudNeuer = computed(() => (p.value ? p.value.nurCloud.length + p.value.dateienCloud + (p.value.einstellungenCloud ? 1 : 0) : 0))
const hierNeuer = computed(() => (p.value ? p.value.nurHier.length + (p.value.einstellungenHier ? 1 : 0) : 0))
const andereWarten = computed(() => (p.value ? p.value.andereBilder + p.value.andereDateien : 0))

const urteil = computed(() => {
  if (!syncState.verbunden) return { cls: 'grau', ico: '📴', titel: 'Nur auf diesem Gerät gespeichert', text: 'Die App ist hier nicht mit Google Drive verbunden.' }
  if (syncState.laeuft) return { cls: 'blau', ico: '🔄', titel: 'Abgleich läuft …', text: syncState.aktuell }
  if (syncState.offen || hierNeuer.value) return { cls: 'gelb', ico: '⏳', titel: 'Noch nicht alles in der Cloud', text: 'Auf diesem Gerät ist alles gespeichert, der Upload steht noch aus.' }
  if (!online.value) return { cls: 'grau', ico: '📴', titel: 'Offline', text: 'Alles von diesem Gerät ist in der Cloud. Ob dort Neueres liegt, lässt sich gerade nicht prüfen.' }
  if (prueft.value) return { cls: 'blau', ico: '🔎', titel: 'Vergleiche mit der Cloud …', text: '' }
  if (!p.value) return { cls: 'grau', ico: '❔', titel: 'Alles von hier ist in der Cloud', text: 'Ob dort Neueres von einem anderen Gerät liegt, ist noch nicht geprüft.' }
  if (cloudNeuer.value) return { cls: 'gelb', ico: '⬇', titel: 'In der Cloud liegt Neueres', text: 'Ein anderes Gerät hat etwas geändert. Bitte abgleichen.' }
  if (syncState.bilderRunter) return { cls: 'gelb', ico: '⬇', titel: 'Bilder noch nicht heruntergeladen', text: `${syncState.bilderRunter} Bild(er) liegen in der Cloud, aber noch nicht auf diesem Gerät.` }
  if (andereWarten.value) return { cls: 'gelb', ico: '📱', titel: 'Ein anderes Gerät ist noch nicht fertig', text: `${andereWarten.value} Bild(er) oder Datei(en) müssen dort noch hochgeladen werden.` }
  return { cls: 'gruen', ico: '✓', titel: 'Dieses Gerät und die Cloud sind auf demselben Stand', text: `Geprüft ${new Date(p.value.zeit).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` }
})

const zeilen = computed(() => [
  { t: WORT.viele, n: anzahl.value.burgen, offen: syncState.offenDaten, text: `${syncState.offenDaten} noch nicht in der Cloud` },
  { t: 'Bilder', n: anzahl.value.bilder, offen: syncState.bilderHoch, text: `${syncState.bilderHoch} warten auf Upload (${mb(syncState.bytesHoch)})` },
  { t: 'Dateien', n: anzahl.value.dateien, offen: syncState.dateienHoch, text: `${syncState.dateienHoch} warten auf Upload (${mb(syncState.bytesDateien)})` },
  { t: 'Kataloge, Einstellungen, Löschungen', n: '', offen: syncState.offenSonst, text: `${syncState.offenSonst} noch nicht in der Cloud` },
])

function geraetText(g) {
  const teile = []
  if (!g.aktuell) teile.push('hat die neuesten Änderungen noch nicht geholt')
  if (g.hoch) teile.push(`${g.hoch} Bild(er)/Datei(en) nicht hochgeladen`)
  if (g.runter) teile.push(`${g.runter} Bild(er) nicht heruntergeladen`)
  return teile.join(' · ') || 'auf demselben Stand wie die Cloud'
}
const zeit = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'noch nie')

function nameSpeichern() {
  if (!name.value.trim() || name.value.trim() === geraetName()) return
  setGeraetName(name.value)
  toast('Name gespeichert – erscheint nach dem nächsten Abgleich auch auf den anderen Geräten.', 4000)
}
</script>

<template>
  <div class="page">
    <div class="page-head"><h1>☁ Status <small>{{ aktiv.name }}</small></h1></div>

    <section class="card urteil" :class="urteil.cls">
      <span class="urteil-ico">{{ urteil.ico }}</span>
      <div>
        <strong>{{ urteil.titel }}</strong>
        <p v-if="urteil.text">{{ urteil.text }}</p>
      </div>
    </section>

    <div v-if="syncState.verbunden" class="row status-knoepfe">
      <button class="btn primary" :disabled="syncState.laeuft || prueft || !online" @click="abgleichen">🔄 Jetzt abgleichen</button>
      <button class="btn" :disabled="syncState.laeuft || prueft || !online" @click="pruefen(true)">🔎 Nur prüfen</button>
    </div>
    <p v-else><router-link to="/daten" class="btn primary">Mit Google Drive verbinden</router-link></p>
    <p v-if="fehler" class="fehler">{{ fehler }}</p>

    <section class="card">
      <h2>Dieses Gerät</h2>
      <ul class="status-liste">
        <li v-for="z in zeilen" :key="z.t">
          <span class="status-name">{{ z.t }} <span class="hint">{{ z.n }}</span></span>
          <span v-if="!syncState.verbunden" class="ampel grau">nur lokal</span>
          <span v-else-if="z.offen" class="ampel gelb">⏳ {{ z.text }}</span>
          <span v-else class="ampel gruen">✓ in der Cloud</span>
        </li>
        <li v-if="syncState.bilderRunter">
          <span class="status-name">Bilder aus der Cloud</span>
          <span class="ampel gelb">⬇ {{ syncState.bilderRunter }} fehlen hier noch</span>
        </li>
      </ul>
      <p class="hint">Letzter Abgleich: {{ zeit(syncState.letzter) }}<template v-if="syncState.wartet"> · {{ syncState.wartet }}</template></p>
    </section>

    <section v-if="p && (p.nurHier.length || p.nurCloud.length)" class="card">
      <h2>Unterschiede</h2>
      <template v-if="p.nurHier.length">
        <h3>Hier neuer, noch nicht in der Cloud</h3>
        <ul><li v-for="b in p.nurHier" :key="b.id">{{ b.name }}</li></ul>
      </template>
      <template v-if="p.nurCloud.length">
        <h3>In der Cloud neuer, noch nicht hier</h3>
        <ul><li v-for="b in p.nurCloud" :key="b.id">{{ b.name }}</li></ul>
      </template>
    </section>

    <section v-if="syncState.verbunden" class="card">
      <h2>Alle Geräte</h2>
      <p v-if="!p" class="hint">Der Stand der anderen Geräte erscheint nach „Nur prüfen“ oder „Jetzt abgleichen“.</p>
      <p v-else-if="!p.geraete.length" class="hint">Noch kein Gerät hat sich gemeldet. Bitte einmal abgleichen.</p>
      <ul v-else class="status-liste">
        <li v-for="g in p.geraete" :key="g.id">
          <span class="status-name">{{ g.name }} <span v-if="g.ich" class="hint">(dieses Gerät)</span><br /><span class="hint">zuletzt abgeglichen {{ vorZeit(g.zeit) }}, {{ zeit(g.zeit) }}</span></span>
          <span class="ampel" :class="g.aktuell && !g.hoch && !g.runter ? 'gruen' : 'gelb'">{{ geraetText(g) }}</span>
        </li>
      </ul>
      <p class="hint">
        Gezeigt wird der Stand beim letzten Abgleich des jeweiligen Geräts. Was dort danach ohne Netz oder ohne Anmeldung
        erfasst wurde, ist hier erst nach dessen nächstem Abgleich sichtbar.
      </p>
      <form class="row nowrap" @submit.prevent="nameSpeichern">
        <input v-model="name" maxlength="40" aria-label="Name dieses Geräts" />
        <button class="btn small" type="submit">Gerät umbenennen</button>
      </form>
    </section>
    <p v-if="appStand" class="hint">App-Version {{ appVersion }} vom {{ zeit(appStand) }}</p>
  </div>
</template>
