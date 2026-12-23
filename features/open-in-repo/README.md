# open-in-repo

Adds a link to the project's repository in the thread details panel, right below **Open in** your editor.

By [iledesma08](https://github.com/iledesma08).

<img src="screenshots/thread-details.png" width="380" alt="Thread details panel with an Open in GitHub row below Open in VS Code">

## How it works

- Clicking the row opens the repository's page.
- The label and icon match the host, such as GitHub or GitLab.
- The address comes from the project's `origin` remote. SSH remotes become web links, and any username, password or token in the remote is removed.
- The row is hidden when the remote has no web page to open, such as a local path.

There is nothing to configure.

## How it's built

It adds one row to T3 Code's `ThreadDetailsPanel.tsx`. The rest is in [`files/apps/web/src/yerba/open-in-repo`](files/apps/web/src/yerba/open-in-repo), with unit tests for how the link is resolved.
