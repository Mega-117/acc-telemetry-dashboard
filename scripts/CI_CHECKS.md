# Controlli CI condivisi

`ci-checks.json` definisce comandi, directory e timeout dei controlli bloccanti.
`ci_checks.py` li esegue sia in GitHub Actions sia nel green gate desktop.
Un nuovo controllo va aggiunto al manifest, non duplicato nei due consumer.

Prerequisiti: Node dalla `.node-version` sul PATH, Python dalla `.python-version`,
PowerShell 7 (`pwsh`) e Java 21. Nel repository frontend:

```text
python -m pip install -r requirements-ci.txt
```

Nella directory `nuxt`, installare le dipendenze con `npm ci`. Tornati nella root:

```text
python scripts/ci_checks.py --group all
```

`--group frontend` esegue typecheck, lint, pipeline e, in una corsa sola, tutti i test con la
copertura (`nuxt/vitest.coverage.config.ts`): prima in parallelo, poi da sole le due prove
con l'emulatore RTDB demo. `--group python` esegue flake8 e pytest. `--list` mostra il piano senza
eseguirlo. Il gate desktop richiama entrambi e conserva i controlli aggiuntivi
Electron/logger/emulatori.

Il lint e' bloccante dal 23/10/2026 (PIP-132, PIP-591): gli errori gia' esistenti
`no-explicit-any` e `max-lines` sono in `nuxt/eslint-suppressions.json`, che conta
per file e regola. Quando si riduce il debito: `npx eslint . --prune-suppressions` in
locale e commit del file; mai rigenerarlo in CI.

Il runner rifiuta versioni Node/Python e dipendenze Python diverse da quelle
dichiarate. Su Windows invoca npm col Node selezionato, evitando il Node implicito
accanto a `npm.cmd`; anche la pipeline PowerShell usa il PATH.
I test che richiedono API browser dichiarano `@vitest-environment jsdom`.

Al primo errore il gruppo si ferma e dice che cosa non ha eseguito; con `--all` esegue tutto
(per la diagnosi) e riporta ogni errore nel riepilogo.
Solo pytest exit 5 (nessun test raccolto), se dichiarato, puo' essere neutro;
exit 1 e timeout restano bloccanti. Un timeout chiude soltanto l'albero di processi
avviato dal runner. Non eseguire i test su porte emulatori occupate da altri task.

Il verde locale e' il prerequisito: prima di considerare verificata la pubblicazione,
controllare anche Actions sullo stesso SHA. Il runner non esegue generate o deploy;
Cloudflare/Pages restano subordinati ai due job CI verdi.
