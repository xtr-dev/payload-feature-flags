/**
 * Most flags the dashboard loads, both when the server renders it and when the
 * browser reloads the list afterwards. The two requests must use one number:
 * with a smaller limit in the browser, flags past it vanish from the table a
 * moment after the page appears.
 *
 * This lives in its own module, without `'use client'`, because the server
 * component needs the number itself. A value imported from a client module
 * arrives on the server as a reference to that module instead.
 */
export const DASHBOARD_FLAG_LIMIT = 1000
