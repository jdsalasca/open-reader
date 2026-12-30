/** Versión visible en el pie de la portada. Se sube a mano en cada entrega. */
export const APP_VERSION = '1.15.0'

/** Fecha del build (la inyecta vite). Sirve para saber qué está viendo alguien. */
export const BUILD_DATE = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : 'dev'
