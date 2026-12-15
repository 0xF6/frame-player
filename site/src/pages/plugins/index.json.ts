/*
  The catalog's index, which Frame Player 2 reads at this address (src-skathi/src/plugins/index.rs):
  every listed entry, built by the same function the catalog's tools use (plugins/tools/index-file.mjs).
  The Site workflow signs the built file before it deploys it (`index.json.sig`, by
  src-skathi/scripts/plugin-index.mjs); a build without the key — a preview, a fork, a local one —
  has an index no player accepts.

  `sequence` is the build's time in seconds: it only grows, and the player refuses an index older
  than the last it took, so an old signed index served again changes nothing.
*/
import type { APIRoute } from 'astro'
import { indexOf } from '../../../../plugins/tools/index-file.mjs'
import { listedPlugins } from '../../plugins.ts'

export const GET: APIRoute = async () => {
  const now = new Date()
  const entries = (await listedPlugins()).map((p) => p.data)
  const body = indexOf(entries, Math.floor(now.getTime() / 1000), now.toISOString().replace(/\.\d+Z$/, 'Z'))
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}
