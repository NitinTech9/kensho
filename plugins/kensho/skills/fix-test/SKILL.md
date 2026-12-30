---
name: fix-test
description: Find out why an automated test fails and fix it, or show that the product is wrong. Use when the user pastes a test error or says a test is failing or flaky.
argument-hint: <test file or error>
---

# Fix a failing test

Given: `$ARGUMENTS`

1. Look for the error in `.kensho/knowledge/failures.md` and `known-bugs.md`. Someone may have solved it.
2. Run `kensho config` to find the stack pack, then `<pack> guide fix` and follow it.
3. Run the test yourself and read the full error. Decide which it is, and say why:
   - **The test is wrong:** fix the cause. Never add a fixed wait, loosen an assertion, or skip the test.
   - **The product is wrong:** leave the assertion alone. Give the user the steps, expected and actual results.
   - **The environment is wrong** (app down, data missing, sign-in expired): say what to fix.
4. Run it again. For a flaky test, run it at least 5 times. Report the real result.
5. If the cause could come back, offer to add a row to `failures.md`.
