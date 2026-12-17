# uqr, vendored

`index.js` and `index.d.ts` are the published build of [uqr](https://github.com/unjs/uqr)
version **0.1.3**, MIT, by the unjs organisation. The encoder itself derives from
Project Nayuki's QR reference implementation, which is why the licence names them.
Nothing in these two files was modified. `LICENSE` is the one shipped in the package.

## Why it is copied here instead of installed

It was added on 2026-09-17, on an evening when another session was working in this
same tree and `node_modules` had already been damaged by a `pnpm` run from an agent
worktree. Adding a dependency means a lockfile change and a reinstall with the app
closed. Copying two files does not.

The end state is the ordinary dependency. To get there: `pnpm add uqr` in
`apps/infinity-edition` with the app closed, change the one import in
`components/ui/QrCode.tsx` from `../../lib/vendor/uqr` to `uqr`, delete this folder.
Nothing else reaches into it.

## What it costs

Measured on 2026-09-17 by bundling it with the repo's own esbuild: **10.8 KB
minified**, 4.1 KB gzipped, no dependencies. The 1.4.5 installer is 193.8 MB.

## The trade this copy makes

A vendored copy is invisible to `pnpm audit` and to the update watchlist in doc 49.
That is acceptable for a QR encoder: it takes a string, returns a matrix of
booleans, reads no file and opens no socket. It is also frozen, so it cannot drift
under us.
