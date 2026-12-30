# What a stack pack must provide

A stack pack teaches Kensho one test tool. It is a plugin named `kensho-<tool>` with a command of the same name in `bin/`. The core calls only these:

| Command | What it does |
|---|---|
| `kensho-<tool> doctor` | Checks the tool is installed. Exit 0 when ready |
| `kensho-<tool> init` | Creates missing starter files. Never overwrites one |
| `kensho-<tool> guide api\|ui\|fix` | Prints the rules for writing or fixing tests |
| `kensho-<tool> lint <files...>` | Checks test files against those rules. Exit 1 on an error |
| `kensho-<tool> run --ticket <ID> --layer api\|ui <files...>` | Runs the tests and writes the run record |

A pack may support one layer only. It then refuses the other with a clear message.

## The run record

`run` writes `.kensho/tickets/<ID>/run-<layer>.json`. The core reads it to decide whether a step is done:

```json
{
  "layer": "api",
  "at": "2026-01-31T10:00:00.000Z",
  "ok": true,
  "passed": 6, "failed": 0, "flaky": 0, "skipped": 1,
  "files": { "tests/api/orders.spec.ts": "<first 16 characters of the file's SHA-256>" },
  "failures": [{ "test": "TC-3 ...", "file": "tests/api/orders.spec.ts:40", "error": "..." }]
}
```

- `ok` is true only when at least one test passed and none failed. A run where every test was skipped proves nothing.
- `files` paths are relative to the project folder.
- `run` refuses to start when the target address matches `app.blockedHosts`.

## Citing cases

Each test puts `TC-<id>` in its title or in a comment inside it. `kensho coverage` looks for that text, so it works in any language.
