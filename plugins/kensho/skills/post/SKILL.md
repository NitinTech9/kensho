---
name: post
description: Add the approved test cases of a ticket to Jira as linked test issues, without creating duplicates.
argument-hint: <ticket>
disable-model-invocation: true
---

# Post approved cases to Jira

Argument: `$ARGUMENTS`, the ticket id. This creates issues other people see, and a create that seems to fail may still have worked. So look before every create.

1. Run `kensho status <ID>`. Without a valid approval, stop and suggest `/kensho:cases <ID>`.
2. Read the `jira` settings from `kensho config`. If the session has no Jira tool, say so and stop.
3. Run `kensho step <ID> jira running`.
4. **Settle leftovers.** Run `kensho jira show <ID>`. For each case under `pending`, search Jira for its summary. Found: `kensho jira add <ID> <case>=<KEY>`. Not found, after searching twice a minute apart: `kensho jira release <ID> <case>`. A claim made in this session is released with `--token <the token its claim printed>`. Without the token it refuses a claim less than 15 minutes old, because another session may still be creating that issue.
5. **Find what is already there.** Search Jira for every issue of type `testIssueType` linked to the ticket, reading all pages. Run `kensho jira linked <ID> <KEY...>` (no keys if there are none). For each one that checks the same thing as a case, run `kensho jira add <ID> <case>=<KEY>`. `add` accepts only a case you claimed or an issue recorded by `kensho jira linked`. If the search fails, stop.
6. **Create the rest in batches of 5:**
   1. `kensho jira claim <ID> <cases...>`. Keep the token it prints
   2. Create each issue: project from the ticket key, type `testIssueType`, the case text as the summary (at most 255 characters), and any `extraFields`. Put `given` and `expected` in the description.
   3. `kensho jira add <ID> <case>=<KEY> ...`
   4. Link each new issue to the ticket with `linkType`.
   
   If a create fails or times out, do not repeat it. Go back to step 4.
7. **Read back:** search the linked tests again and compare the count with the record. Create any missing links.
8. **Offer** a comment on the ticket with the findings and the list of new tests. Show the text and post it only if the user agrees, then read the comments to confirm it is there once.
9. Run `kensho step <ID> jira done`.

Report how many were created, how many already existed, and anything that failed.
