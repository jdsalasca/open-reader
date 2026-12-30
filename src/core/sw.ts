import { isDesktop } from './desktop'

/**
 * El service worker cachea la app para que funcione sin red, pero eso deja a
 * los móviles semanas con la versión del primer día: Chrome solo revisa si hay
 * una nueva cada 24 h y la página no se recarga sola. Aquí forzamos la
 * comprobación en cada visita y recargamos cuando la nueva toma el control.
 *
 * La app de escritorio ya lleva su build dentro: no usa service worker y borra
 * el que haya quedado de una ejecución anterior para no mostrar la versión vieja.
 */
export function keepAppUpdated(): void {
  if (!('serviceWorker' in navigator)) return

  if (isDesktop()) {
    void Promise.all([
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((registration) => registration.unregister()))),
      'caches' in window
        ? caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        : Promise.resolve(),
    ]).catch(() => undefined)
    return
  }

  const hadController = Boolean(navigator.serviceWorker.controller)

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // en la primera instalación también cambia el controlador: no recargar
    if (hadController) window.location.reload()
  })

  void (async () => {
    try {
      const { registerSW } = await import('virtual:pwa-register')
      registerSW({ immediate: true })
      const registration = await navigator.serviceWorker.ready
      await registration.update()
    } catch {
      /* sin service worker disponible (modo privado o navegador viejo) */
    }
  })()
}
