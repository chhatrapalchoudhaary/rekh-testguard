# Security

rekh runs the test commands from the task file you give it. Treat a task file like a script.

- Use `--runner docker` for tasks you didn't write. Test runs then have no network access and only see the temporary work directory.
- The local runner is not a sandbox.

To report a vulnerability in rekh itself, please open a private security advisory on GitHub instead of a public issue.
