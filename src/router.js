import { createRouter, createWebHashHistory } from 'vue-router'
import ListeView from './views/ListeView.vue'
import { kompakt, istHandy } from './kompakt.js'

export const router = createRouter({
  // Hash-Routing: funktioniert ohne Server-Konfiguration (z. B. GitHub Pages)
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: ListeView },
    { path: '/karte', component: () => import('./views/KarteView.vue') },
    { path: '/feld', component: () => import('./views/FeldView.vue') },
    { path: '/feld/einstellungen', component: () => import('./views/KompaktEinstellungen.vue') },
    { path: '/burg/:id', component: () => import('./views/BurgEdit.vue') },
    { path: '/kataloge', component: () => import('./views/KatalogView.vue') },
    { path: '/pflege', component: () => import('./views/PflegeView.vue') },
    { path: '/status', component: () => import('./views/StatusView.vue') },
    { path: '/papierkorb', component: () => import('./views/PapierkorbView.vue') },
    { path: '/felder', component: () => import('./views/FelderView.vue') },
    { path: '/verwaltung', component: () => import('./views/VerwaltungView.vue') },
    { path: '/daten', component: () => import('./views/DatenView.vue') },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

// Auf dem Handy direkt im Kompaktmodus starten (nur beim Öffnen der App auf der Startseite)
let ersterAufruf = true
router.beforeEach((to) => {
  const erster = ersterAufruf
  ersterAufruf = false
  if (erster && sessionStorage.getItem('datenbank.gewechselt')) {
    sessionStorage.removeItem('datenbank.gewechselt')
    return // nach einem Datenbankwechsel auf der gewählten Seite bleiben
  }
  if (erster && to.path === '/' && kompakt.startAufHandy && istHandy()) return '/feld'
})
