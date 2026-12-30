---
name: setup
description: Set up Kensho in this project, or check an existing setup. Use when the user asks to set up, configure or install Kensho here, or when a kensho command says the project is not set up.
---

# Set up Kensho

If `.kensho/config.json` exists, run `kensho doctor`, explain anything it reports and stop.

Otherwise:

1. **Look before asking.** Check `package.json`, `pom.xml`, `build.gradle` and the test folders to see which test tool is in use and where tests live.
2. **Ask the user once**, for only what you could not find out:
   - the project name
   - the stack pack for API tests and for UI tests (they can differ, and either can be none)
   - the local address of the app
   - the Jira site and project key, if they use Jira
   - the folders on this computer that hold the product code, if they have it
3. Run `kensho init` with `--name`, `--api`, `--ui`, `--jira-site` and `--jira-project` as they apply.
4. Edit `.kensho/config.json`: set `app.baseUrl` and `paths` to match the project. Ask whether any address must never be tested, such as production, and put it in `app.blockedHosts`.
5. Write folders that exist only on this computer to `.kensho/config.local.json` as `{"productCode": {"paths": [...]}}`. Put the matching GitHub repos (`owner/name`) in `productCode.repos` in `config.json`, because those are shared.
   Claude Code also needs permission to read those folders. Offer to add them to `permissions.additionalDirectories` in `.claude/settings.local.json`, which stays on this computer. Without it the analysis cannot see the code. Kensho keeps them read only.
6. For each stack pack, run `<pack> init`. It adds missing starter files and never overwrites one. Tell the user which commands it says to run, and offer to run them.
7. Offer to add these to `permissions.allow` in `.claude/settings.json`, so the agents are not stopped at every step: `Bash(kensho:*)` and `Bash(<pack>:*)`. Add them only if the user agrees. This does not let anything approve test cases: only a message the user sends does that.
8. Run `kensho doctor` and fix what it reports.

Finish with what was created, what is still missing, and the next command: `/kensho:analyze <ticket>`.
