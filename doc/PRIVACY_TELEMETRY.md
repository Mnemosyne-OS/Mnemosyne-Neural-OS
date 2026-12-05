# Privacy and telemetry

**Last checked:** 2026-12-05

## Telemetry

- **No telemetry SDK:** no Sentry, Mixpanel, PostHog, Google Analytics or other analytics tool in the application.
- **No usage data:** the app does not report what you do in it, to us or to anyone else.
- **Calls to our server:** while the app is open, it talks to `gate.mnemosyne-os.com`. It checks the licence at start (licence id and machine fingerprint), reads the credit balance about every 5 minutes and the announcements every 2 hours, and loads the app catalog when you open the store. Our server logs can therefore show when a licence has the app open.
- **Calls you configure:** the model providers you add (OpenAI, OpenRouter, Ollama, etc.) receive your questions and the passages chosen to answer them.
- **The full list:** every host the app may contact, with its reason, is in the [egress declaration](../egress-audit/egress-declaration.md). You can check it from outside the app with the [diagnostic port](../egress-audit/README.md).
- **electron-updater:** update checks only against the configured release server (no additional tracking on Mnemosyne side).

## Sensitive data

- **API keys** are stored preferably in the OS secure storage (Electron `safeStorage`: Keychain / DPAPI / libsecret) when available; otherwise in the local config file.
- Handled by the secure-storage and config services in the main process (`safeStorage`-backed).

## If things change

If optional telemetry is ever added (e.g. anonymous crash reports), it must be:

- **disabled by default**;
- **clearly documented** in settings and docs;
- **GDPR compliant** (consent, information, right to erasure).
