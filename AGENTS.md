# ProShock Portal

## Testing and Git commits

- Leave changes unstaged and uncommitted by default, even when tests pass.
  At handoff, briefly list repositories with uncommitted changes and report
  test results and any gaps. Do not routinely ask for permission to commit.
- Commit or amend only at the user's explicit request. Stage only the
  requested changes. Implementation, build, and test requests alone do
  not grant permission.
- Before committing or amending, run the relevant checks on the final
  working-tree changes. If any required check fails or cannot run, leave
  the changes uncommitted.
- Apply this rule separately to each repository. A request to commit in a
  submodule does not authorize committing its pointer in the parent repository.
