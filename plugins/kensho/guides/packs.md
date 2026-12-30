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

## Citing cases

Each test puts `<ticket>:TC-<id>` in its **title**, for example `ABC-123:TC-4`. The ticket is part of it because case numbers start at 1 for every ticket, and tests for several tickets share a file. A test may cite more than one case.

## What `run` must do

1. Refuse when the ticket has no `cases.json`, or when the target address matches `app.blockedHosts`.
2. Take the target from the config only: `app.apiUrl` (or `app.baseUrl` without one) for `api`, `app.baseUrl` for `ui`. An address from the environment is ignored, so a run cannot be pointed somewhere else.
3. Lint the files first, and run nothing when lint reports an error.
4. Run without retries, and with a focused test (`.only`) as an error.
5. Write the run record, whatever the result.
6. Warn when a file in the other layer's run record for the same ticket has changed, because that run no longer counts. The core warns too, from `kensho status` and `kensho step`.

## The run record

`run` writes `.kensho/tickets/<ID>/run-<layer>.json`. The core reads it to decide whether a step is done:

```json
{
  "ticket": "ABC-123",
  "layer": "api",
  "at": "2026-01-31T10:00:00.000Z",
  "target": "http://localhost:3000",
  "ok": true,
  "passed": 5, "failed": 0, "flaky": 0, "skipped": 1, "expectedFailures": 1,
  "failures": [{ "test": "ABC-123:TC-3 ...", "file": "tests/api/orders.spec.ts:40", "error": "..." }],
  "tests": [{ "title": "Cancel an order > ABC-123:TC-2 cancels an unshipped order", "file": "tests/api/orders.spec.ts", "status": "passed" }],
  "files": { "tests/api/orders.spec.ts": "<first 16 characters of the file's SHA-256>" },
  "sig": "<HMAC, see below>"
}
```

- `tests` has one entry for each test in the named files. `status` is `passed`, `failed`, `skipped`, `flaky` or `expected-failure` (a test marked as a known bug that did fail). An entry that is `failed` or `expected-failure` also has `error`: what the test reported, so a reader can see that a known-bug test failed for the known bug's reason.
- `ok` is true only when nothing failed or was flaky, and at least one test ran to its expected result.
- `files` lists every file the result depends on that the pack can find: the named tests, the project files they import, and the tool's config. Paths are relative to the project folder.
- Write the file to a temporary name and rename it, so a reader never sees half a record.

## What the core does with it

`kensho step <ID> <layer> done` accepts the record only when all of this holds:

- the signature is right, and `ticket`, `layer` and `target` are the ones asked for
- `at` is not before the approval of the cases
- `ok` is true, and every file in `files` still has the same hash
- every approved case of the layer is cited by at least one test, and every test citing it `passed`
- for a case with `knownBug`, every test citing it is an `expected-failure` instead. An expected failure for any other case is refused

So a skipped test, a comment that names a case, or a test marked as expected to fail without an approved `knownBug` does not make a step done.

## The signature

Records that gate work are signed, so a record written by hand is not accepted. The key is the trimmed text of `~/.config/kensho/key`. Whoever needs it first creates it: 32 random bytes as hex, file mode 600, in a folder with mode 700.

`sig` is the HMAC-SHA256, as hex, of `JSON.stringify(record)` before `sig` is added, with the fields in the order they are written to the file.

This stops a record that was written by mistake or by a shortcut. It is not protection against a person on the same computer, who can read the key.
