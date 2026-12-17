# Contributing to the Mnemosyne OS interface

Thank you for reading this before you open a pull request.

## How this repository works

This repository is exported from the private Mnemosyne OS repository. When we
accept your pull request, we apply it there. Your change then comes back here
with the next export, under your name.

## The contributor licence agreement

Before we merge your first pull request, you sign the Mnemosyne OS contributor
licence agreement. A bot asks you on the pull request. Signing takes one
comment.

You keep the copyright in your code. The agreement lets the maintainer ship
your code with the closed memory engine, and offer the interface under other
licences. Your accepted code stays available under the AGPL.

## Before you open a pull request

1. Run `npm run typecheck` and `npm run build`. Both must pass.
2. Load your build in the app, as the README explains, and check your change
   there.
3. Keep the pull request to one change.

## House rules for the code

- Write code comments in English.
- Pass every string a person sees through `t()` from `useI18n()`. Add the key
  to the seven locales in `apps/infinity-edition/src/renderer/src/i18n/locales`
  (en, fr, es, de, pt, ru, zh).
- Use the CSS variables of the theme, such as `var(--text-muted)`, rather
  than fixed colours.
- Log, show or rethrow every error you catch.
- Give every async call a timeout.
- Return a cleanup function from every `useEffect` that adds a listener, a
  timer or an animation frame.
- Show the three states of a component that loads data: loading, error and
  data.

## Bugs and questions

Open an issue. Say what you did, what you expected and what happened. Add
your Mnemosyne OS version and your operating system.

For a security problem, write to dev@mnemosyne-os.io instead of opening an
issue.
