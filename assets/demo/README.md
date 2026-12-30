# The pictures in the README

`kensho-demo.gif` is the animation at the top of the root [README](../../README.md). The pictures in `steps/` are the ones in its section "What happens at each step".

## Making them again

```
pip install pillow
python3 assets/demo/render.py
```

`render.py` draws each text file here as a terminal: `kensho-demo.txt` becomes the animation, and each `steps/<name>.txt` becomes `steps/<name>.png`. To change a picture, change its text file and run the script. It uses Menlo on a Mac and DejaVu Sans Mono elsewhere, so a picture made on another computer looks slightly different.

## What they show, and what they do not

They are **scripted, not recorded.** Nothing here is a capture of a live terminal.

`kensho-demo.txt` replays the first run of ticket DEMO-1 against the [demo app](../../examples/demo-app/README.md), which breaks one of its ticket's rules on purpose:

- **Taken from that run:** the 15 user flows, the 12 cases and 12 findings, the approval code, the run result (6 passed, 1 failed), the failing test and its "Expected: 409, Received: 200", and the reviewer's 7 of 7.
- **Printed by the commands as shown:** the lines under `kensho review`, the approval reply, the run summary and the `kensho verdict` line. Long lines are shortened: the failing test's title is cut to its case, and `kensho review` prints the whole list before the approval line.
- **Written for the demo:** the lines that begin with `●` and are a sentence, which stand for Claude's own summary, and the last line. The order of the tool calls follows the skills in `plugins/kensho/skills`.
- **Changed:** the approver's name.

The pictures in `steps/` are examples for a ticket called ABC-123. Their counts, approval code and Jira keys are made up. The output of `kensho init` and `kensho-playwright init` in `setup.txt` was checked against the commands.

**Keep them true.** When a command's output or a skill's steps change, change the text files and make the pictures again.
