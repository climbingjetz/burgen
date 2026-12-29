<script setup>
import { onMounted, watchEffect } from 'vue'
import { toastText } from './composables/toast.js'
import { syncState, autoSync, starteAutomatik } from './sync.js'
import { papierkorbAufraeumen } from './store.js'
import { neueVersion, neuLaden } from './version.js'
import { appTitel } from './datenbanken.js'
import { felderNeu } from './eigeneFelder.js'
import DatenbankWahl from './components/DatenbankWahl.vue'
import SyncLeiste from './components/SyncLeiste.vue'
import StatusKnopf from './components/StatusKnopf.vue'
import { sicherungState, starteSicherungsplan } from './sicherung.js'

watchEffect(() => (document.title = appTitel()))

// Beim Start: offene Änderungen zählen, – falls noch angemeldet – abgleichen
// und bei besserem Netz / Rückkehr in die App automatisch weitermachen
onMounted(async () => {
  await papierkorbAufraeumen()
  autoSync()
  starteAutomatik()
  starteSicherungsplan() // lokale Sicherung: Datenbank 2×, Bilder 1× täglich
})
</script>

<template>
  <header class="topbar">
    <DatenbankWahl />
    <StatusKnopf />
    <nav class="mainnav">
      <router-link to="/"><span class="ico">📋</span><span>Liste</span></router-link>
      <router-link to="/karte"><span class="ico">🗺️</span><span>Karte</span></router-link>
      <router-link to="/feld" class="nav-feld"><span class="ico">📍</span><span>Feld</span></router-link>
      <router-link to="/kataloge"><span class="ico">🗂️</span><span>Kataloge</span></router-link>
      <router-link to="/pflege" class="nav-daten">
        <span class="ico">{{ sicherungState.laeuft ? '⏳' : '🧰' }}</span><span>Pflege</span>
        <span v-if="sicherungState.brauchtFreigabe || sicherungState.fehler" class="nav-badge" title="Sicherung braucht Aufmerksamkeit">!</span>
      </router-link>
      <router-link to="/daten" class="nav-daten">
        <span class="ico">{{ syncState.laeuft ? '🔄' : '💾' }}</span><span>Daten</span>
        <span v-if="syncState.offen && !syncState.laeuft" class="nav-badge" :title="`${syncState.offen} Änderung(en) / Bild(er) noch nicht in Google Drive`">{{ syncState.offen }}</span>
      </router-link>
    </nav>
  </header>
  <div v-if="neueVersion" class="version-leiste">
    <span>✨ Neue Version der App ist da. Offene Eingaben bitte vorher speichern.</span>
    <button class="btn small" @click="neuLaden">Neu laden</button>
  </div>
  <div v-else-if="felderNeu" class="version-leiste">
    <span>Die eigenen Felder haben sich geändert. Offene Eingaben bitte vorher speichern.</span>
    <button class="btn small" @click="neuLaden">Neu laden</button>
  </div>
  <SyncLeiste />
  <main>
    <router-view />
  </main>
  <transition name="fade">
    <div v-if="toastText" class="toast">{{ toastText }}</div>
  </transition>
</template>
