# Egress declaration

Every destination the app may contact, and why. The app journals each request
with the reason it matches (`userData/egress.jsonl`); a request that matches none
is a finding.

This list was generated on 8 December 2026 from the code of the next version.
Compared with the list published with version 2.4.5, it adds three reasons
(`repo.clone`, `search.container`, `embedded.page`) and hosts under `youtube`,
`google.oauth`, `runtime.install` and `marks.registers`.
[`egress-declaration.json`](egress-declaration.json) holds the same reasons as
data, for `egress-compare.mjs`.

## Destinations

| Reason | Kind | Hosts | Trigger | What leaves | Turn off |
|---|---|---|---|---|---|
| `inference.gate` | ours | `gate.mnemosyne-os.com`, `license-gate.vercel.app` (paths `/api/credits/infer`, `/api/credits/image`, `/api/credits/video`) | action | model name; question; system prompt; memory excerpts chosen to answer; image or video prompt | Settings › Models: pick a local model or your own provider key |
| `credits.balance` | ours | `gate.mnemosyne-os.com`, `license-gate.vercel.app` (paths `/api/credits/balance`, `/api/credits/status`) | timer | credit session token | cannot be turned off |
| `credits.session` | ours | `gate.mnemosyne-os.com`, `license-gate.vercel.app` (paths `/api/challenge`, `/api/credits/token`) | timer | wallet address; signature | cannot be turned off |
| `founder.console` | founder | `gate.mnemosyne-os.com`, `license-gate.vercel.app` (paths `/api/credits/admin`, `/api/admin`) | timer | founder session token | Close the Founders Console |
| `catalog` | ours | `gate.mnemosyne-os.com`, `license-gate.vercel.app` (paths `/api/catalog`, `/api/feedback/ratings`) | action | nothing personal | cannot be turned off |
| `feedback` | ours | `gate.mnemosyne-os.com`, `license-gate.vercel.app` (paths `/api/feedback`, `/api/broadcast`) | timer | feedback the person wrote; last announcement seen | cannot be turned off |
| `bench.share` | ours | `gate.mnemosyne-os.com`, `license-gate.vercel.app` (paths `/api/bench`) | action | the engine bench result: model, engine, speed, machine class | cannot be turned off |
| `license.check` | ours | `gate.mnemosyne-os.com`, `license-gate.vercel.app` | start | licence id; machine fingerprint | cannot be turned off |
| `inference.provider` | provider | `generativelanguage.googleapis.com`, `aiplatform.googleapis.com`, `*.aiplatform.googleapis.com`, `*-aiplatform.googleapis.com`, `api.openai.com`, `openrouter.ai`, `api.anthropic.com`, `api.mistral.ai`, `api.groq.com`, `api.deepseek.com`, `api.x.ai`, `dashscope-intl.aliyuncs.com`, `api.cohere.com`, `api.jina.ai`, `api.minimaxi.chat` | setting | model name; question; system prompt; memory excerpts chosen to answer | Settings › Models: remove the provider key |
| `voice.provider` | provider | `api.elevenlabs.io`, `speech.googleapis.com`, `texttospeech.googleapis.com` | setting | text to speak; audio to transcribe | Settings › Voice: pick a local engine |
| `founder.search` | founder | `www.googleapis.com` (paths `/webmasters/`) | timer | founder Google token; site address | Close the Founders Console |
| `youtube` | person | `www.googleapis.com`, `www.youtube.com`, `www.youtube-nocookie.com`, `i.ytimg.com` (paths `/youtube/`, `/oembed`, `/vi/`, `/embed/`) | action | video id or search asked for; YouTube key or token when connected | Settings › Connectors: disconnect YouTube |
| `license.chain` | provider | `mainnet.base.org`, `base.llamarpc.com`, `base-rpc.publicnode.com` | timer | licence contract address; wallet address | Settings › Licence: RPC address |
| `google.oauth` | provider | `oauth2.googleapis.com`, `www.googleapis.com`, `accounts.google.com`, `sts.googleapis.com`, `iamcredentials.googleapis.com` | setting | OAuth token | Settings › Connectors: disconnect Google |
| `update.check` | download | `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com` (paths `/Mnemosyne-OS/Mnemosyne-Neural-OS/`, `/github-production-release-asset`) | start | installed version | Settings › About: update channel |
| `runtime.install` | download | `github.com`, `files.pythonhosted.org`, `pypi.org` (paths `/packages/`, `/simple/`, `/pypi/`, or paths containing `/releases/download/`, `/archive/`) | action | name of the file asked for; names of the Python packages installed (sent by pip or uv) | cannot be turned off |
| `hf.share` | person | `huggingface.co` (paths `/api/datasets/`) | action | the notebook entries the person chose to share; Hugging Face token | cannot be turned off |
| `model.download` | download | `huggingface.co`, `*.huggingface.co`, `*.hf.co`, `download.pytorch.org` | action | name of the model file asked for | cannot be turned off |
| `wake.model` | download | `raw.githubusercontent.com`, `alphacephei.com` (paths `/snakers4/`, `/vosk/`) | action | nothing personal | cannot be turned off |
| `founder.traffic` | founder | `api.github.com` (paths containing `/traffic/`) | timer | founder GitHub token | Close the Founders Console |
| `founder.stats` | founder | `api.github.com`, `api.npmjs.org`, `registry.npmjs.org` (paths `/repos/Mnemosyne-OS/Mnemosyne-Neural-OS/releases`, `/downloads/`, `/versions/`, `/-/v1/search`) | timer | nothing personal | Close the Founders Console |
| `founder.github` | founder | `api.github.com` (paths `/search/issues`, `/user`, `/orgs/`, `/users/`, or paths containing `/issues/`, `/pulls/`, `/stargazers`, `/forks`, `/security-advisories`) | timer | founder GitHub token | Close the Founders Console |
| `cartridge.install` | download | `api.github.com`, `codeload.github.com`, `raw.githubusercontent.com`, `gitlab.com`, `bitbucket.org` | action | repository asked for | cannot be turned off |
| `repo.clone` | download | `github.com` (paths containing `/info/refs`, `/git-upload-pack`) | action | repository asked for | cannot be turned off |
| `search.container` | download | `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com` | setting | name of the image pulled; the search query, sent by the container to the search engines | Settings › Web: stop the local search engine |
| `creation.vendor` | download | `cdn.jsdelivr.net` | action | nothing personal | cannot be turned off |
| `stickers.catalog` | download | `googlefonts.github.io`, `fonts.gstatic.com` | action | nothing personal | cannot be turned off |
| `network.tailscale` | download | `pkgs.tailscale.com`, `login.tailscale.com` | action | nothing personal | cannot be turned off |
| `vulns.mirror` | download | `api.osv.dev`, `storage.googleapis.com` (paths `/v1`, `/osv-vulnerabilities/`) | action | package names checked | cannot be turned off |
| `marks.registers` | download | `data.gov.au`, `ised-isde.canada.ca`, `opic-cipo.ca`, `www.data.gouv.fr`, `static.data.gouv.fr`, `api.uspto.gov`, `opendata.prv.se` | action | USPTO key when the person set one; the public login printed on data.prv.se (FTP, no TLS) | cannot be turned off |
| `pheme.feeds` | person | `www.reddit.com`, `reddit.com`, `hn.algolia.com` | setting | the subreddit, account or query watched | Pheme: remove the watch |
| `feeds.read` | person | `blog.github.com`, `blog.google`, `deepmind.google`, `feeds.arstechnica.com`, `feeds.bbci.co.uk`, `feeds.npr.org`, `hnrss.org`, `huggingface.co`, `korben.info`, `lobste.rs`, `next.ink`, `openai.com`, `rss.arxiv.org`, `rss.dw.com`, `rss.nytimes.com`, `simonwillison.net`, `techcrunch.com`, `www.01net.com`, `www.20minutes.fr`, `www.aljazeera.com`, `www.cnbc.com`, `www.france24.com`, `www.frandroid.com`, `www.futura-sciences.com`, `www.journaldugeek.com`, `www.latribune.fr`, `www.lefigaro.fr`, `www.lemonde.fr`, `www.liberation.fr`, `www.nasa.gov`, `www.nature.com`, `www.numerama.com`, `www.ouest-france.fr`, `www.quantamagazine.org`, `www.sciencedaily.com`, `www.technologyreview.com`, `www.theverge.com`, `www.wired.com`, `api.openalex.org` | setting | the feed address subscribed to | My Day: remove the feed; or uninstall the cartridge |
| `web.search` | person | `r.jina.ai`, `s.jina.ai`, `duckduckgo.com`, `html.duckduckgo.com` | action | search query or page asked for | Settings › Web |
| `breach.check` | person | `haveibeenpwned.com`, `api.pwnedpasswords.com` | action | email checked; first 5 characters of a password hash | cannot be turned off |
| `publish.services` | person | `api.vercel.com`, `api.buffer.com`, `api.bufferapp.com`, `api.cloudinary.com`, `api.notion.com`, `api.telegram.org` | action | what the person publishes or sends | Settings › Connectors |
| `weather` | person | `api.met.no`, `nominatim.openstreetmap.org` | setting | the place the person set, as a name or as latitude and longitude | Remove the weather widget |
| `ecoflow` | person | `api-e.ecoflow.com`, `api-a.ecoflow.com`, `api.ecoflow.com` | setting | EcoFlow access key and signature; device serial numbers | Settings › Connectors: remove the EcoFlow keys |
| `places.lookup` | person | `api.apify.com` | action | the place search asked for; Apify token | Settings › Connectors: remove the Apify token |
| `tenders.search` | person | `api.ted.europa.eu`, `ted.europa.eu` | action | the tender search asked for | cannot be turned off |
| `research.scout` | person | `export.arxiv.org`, `api.archives-ouvertes.fr` | action | the research query | cannot be turned off |
| `person.address` | person | an address the person chose | setting | depends on the service | Where the person configured it |
| `embedded.page` | person | an address the person chose | action | whatever the embedded page sends: the app does not read it | Close the page or the video |
| `person.lan` | person | an address the person chose | setting | depends on the device | Settings › Governance › Access |
| `connectivity.probe` | probe | `1.1.1.1` | timer | nothing personal | cannot be turned off |

## What each reason is

- `inference.gate`: A chat question, an image or a video on the cloud route paid with Mnemosyne credits; our server forwards it to the model provider.
- `credits.balance`: The credit balance, about every 5 minutes while a wallet exists.
- `credits.session`: Opens or renews the credit session.
- `founder.console`: The founders console reads sales and credits; only on a founder machine.
- `catalog`: The cartridge catalog and its ratings, when the store or a cartridge opens.
- `feedback`: Feedback the person sent, replies to it, and announcements (every 2 hours).
- `bench.share`: An engine bench result, sent only when the person shares it.
- `license.check`: Licence check and the other calls to our server.
- `inference.provider`: The same chat question, sent direct with the person's own key to the provider they configured.
- `voice.provider`: Speech synthesis or dictation with a cloud voice the person configured.
- `founder.search`: Search Console figures of our sites, read by the founders console; only on a founder machine.
- `youtube`: A YouTube video's title and thumbnail, or the person's YouTube data when they connected it.
- `license.chain`: A read of the public Base chain: licences minted, a wallet's balance. Read only, never a transaction.
- `google.oauth`: A Google account the person connected (Vertex, Drive, Calendar), and the token exchange of the Google credentials file they gave for Vertex.
- `update.check`: Update check of the installed app, about 10 s after start (installed app only), and the update itself.
- `runtime.install`: A pinned runtime the person installs: uv, ffmpeg, Piper, Hermes, herdr, COLMAP, an upscaler, a Python wheel. pip and uv make their own requests to the package index: the journal has one line per run, without sizes.
- `hf.share`: Notebook entries the person shares as a pull request on the public dataset, on their click.
- `model.download`: A local model or runtime the person downloads.
- `wake.model`: The wake-word models (voice detection and a small recognizer), on the Install button of the voice settings.
- `founder.traffic`: Repository traffic read by the founders console; at most every 6 hours.
- `founder.stats`: Download counts of our releases and npm packages, read by the founders console; only on a founder machine.
- `founder.github`: The founders console reads issues, pull requests, stars and repositories; only on a founder machine.
- `cartridge.install`: A cartridge installed or updated from a repository, or its latest release looked up.
- `repo.clone`: A GitHub repository cloned with git, when a cartridge asks and the person approves. git makes the requests: the journal has one line per clone, without sizes.
- `search.container`: The local search engine (SearXNG in Docker) the person turned on: Docker pulls its image, then the container queries the search engines for each web search. Neither is the app's own process: the journal has one line per pull, and a capture by process does not see them.
- `creation.vendor`: Three pinned page scripts (about 3.2 MB) for the Creation window, downloaded once on first use.
- `stickers.catalog`: The catalog of animated emoji stickers, when the person opens the sticker library.
- `network.tailscale`: Tailscale, installed or signed in when the person sets up remote access.
- `vulns.mirror`: The vulnerability database, when the person runs a dependency check.
- `marks.registers`: The public trademark registers (Australia, Canada, France, USPTO, and Sweden over FTP), when the person mirrors one.
- `pheme.feeds`: Feeds read by the Pheme cartridge for a watch the person set up.
- `feeds.read`: News feeds the person ticked in the My Day catalogue, and the sources of a house cartridge's watch (Lab Watch: OpenAlex, OpenAI news). A feed the person typed is person.address.
- `web.search`: A web search or a page read the person asked for.
- `breach.check`: A breach check the person runs.
- `publish.services`: A service the person connected: site publishing, Buffer, Cloudinary, Notion, Telegram.
- `weather`: The forecast of the weather widget, and the place name the person typed turned into coordinates.
- `ecoflow`: The state of the EcoFlow power stations of the person, read with the keys they entered.
- `places.lookup`: A search of businesses on a map, through the Apify account of the person.
- `tenders.search`: A search of public tenders on the EU journal (TED), when the person runs one.
- `research.scout`: A search of open papers (arXiv, HAL) by the research agent, when the person asks for one.
- `person.address`: An address the person chose: their mail server (IMAP, SMTP), FTP, RPC, self-hosted model server, a cartridge's feed.
- `embedded.page`: The own requests of a page embedded in the app or in a cartridge (a video player and the hosts it loads from). The journal line names the page in its origin. The request that loads the page is not under this reason: it must be declared like any other.
- `person.lan`: A device on the local network or the person's tailnet (Home Assistant, a NAS, a phone).
- `connectivity.probe`: Checks whether the Internet answers, in hybrid mode only. No data.

## Call sites that do not leave the machine

- `loopback`, only this machine (loopback)
- `none`, not a request of the app (a page served to the phone, a `file:` URL)
- `caller`, a shared wrapper: each of its callers names the reason

## Declared hosts the audit guide does not name

Hosts in this declaration that `AGENT-AUDIT.md` does not list in
« What we expect you to see ». The guide groups some of them under a category
(« the person's own model provider », « the person's own services »).

`license-gate.vercel.app`, `generativelanguage.googleapis.com`, `aiplatform.googleapis.com`, `*.aiplatform.googleapis.com`, `*-aiplatform.googleapis.com`, `api.openai.com`, `openrouter.ai`, `api.anthropic.com`, `api.mistral.ai`, `api.groq.com`, `api.deepseek.com`, `api.x.ai`, `dashscope-intl.aliyuncs.com`, `api.cohere.com`, `api.jina.ai`, `api.minimaxi.chat`, `api.elevenlabs.io`, `speech.googleapis.com`, `texttospeech.googleapis.com`, `www.googleapis.com`, `www.youtube.com`, `www.youtube-nocookie.com`, `i.ytimg.com`, `mainnet.base.org`, `base.llamarpc.com`, `base-rpc.publicnode.com`, `oauth2.googleapis.com`, `accounts.google.com`, `sts.googleapis.com`, `iamcredentials.googleapis.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `files.pythonhosted.org`, `pypi.org`, `*.hf.co`, `download.pytorch.org`, `alphacephei.com`, `api.npmjs.org`, `registry.npmjs.org`, `codeload.github.com`, `gitlab.com`, `bitbucket.org`, `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com`, `cdn.jsdelivr.net`, `googlefonts.github.io`, `fonts.gstatic.com`, `pkgs.tailscale.com`, `login.tailscale.com`, `api.osv.dev`, `storage.googleapis.com`, `data.gov.au`, `ised-isde.canada.ca`, `opic-cipo.ca`, `www.data.gouv.fr`, `static.data.gouv.fr`, `api.uspto.gov`, `opendata.prv.se`, `reddit.com`, `blog.github.com`, `blog.google`, `deepmind.google`, `feeds.arstechnica.com`, `feeds.bbci.co.uk`, `feeds.npr.org`, `hnrss.org`, `korben.info`, `lobste.rs`, `next.ink`, `openai.com`, `rss.arxiv.org`, `rss.dw.com`, `rss.nytimes.com`, `simonwillison.net`, `techcrunch.com`, `www.01net.com`, `www.20minutes.fr`, `www.aljazeera.com`, `www.cnbc.com`, `www.france24.com`, `www.frandroid.com`, `www.futura-sciences.com`, `www.journaldugeek.com`, `www.latribune.fr`, `www.lefigaro.fr`, `www.lemonde.fr`, `www.liberation.fr`, `www.nasa.gov`, `www.nature.com`, `www.numerama.com`, `www.ouest-france.fr`, `www.quantamagazine.org`, `www.sciencedaily.com`, `www.technologyreview.com`, `www.theverge.com`, `www.wired.com`, `api.openalex.org`, `r.jina.ai`, `s.jina.ai`, `duckduckgo.com`, `html.duckduckgo.com`, `haveibeenpwned.com`, `api.pwnedpasswords.com`, `api.vercel.com`, `api.buffer.com`, `api.bufferapp.com`, `api.cloudinary.com`, `api.notion.com`, `api.telegram.org`, `api.met.no`, `nominatim.openstreetmap.org`, `api-e.ecoflow.com`, `api-a.ecoflow.com`, `api.ecoflow.com`, `api.apify.com`, `api.ted.europa.eu`, `ted.europa.eu`, `export.arxiv.org`, `api.archives-ouvertes.fr`
