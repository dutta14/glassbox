# Security policy

## Supported versions

Glassbox is under active development. Security fixes target the latest code on
`main`; older commits and forks do not receive separate security backports.
Update to the latest version when a fix is available.

## Reporting a vulnerability

Please report suspected vulnerabilities privately through
[GitHub's Report a vulnerability form](https://github.com/dutta14/glassbox/security/advisories/new).
A GitHub account is required. Reports go to the repository maintainers rather
than a public issue.

Do not disclose exploit details in public issues, discussions, or pull requests
before maintainers have had a chance to investigate and coordinate a fix.
If the form is unavailable, open an issue saying only that you need a private
reporting channel. Do not include the vulnerability or private data there.

Include, where possible:

- The affected commit or deployed URL, browser version, and operating system.
- A description of the impact and any permissions or user actions required.
- Minimal reproduction steps or a proof of concept using invented notes.
- Relevant redacted logs and suggested mitigations, if known.

Never submit personal archives, credentials, real browser storage exports, or
other people's data. Test only against your own disposable data and authorized
environments. Do not probe other users or disrupt the hosted application.

## What to report

Examples include script execution through note content or Markdown rendering,
unauthorized access to local files or browser-held data, unintended transmission
of private content, and dependency vulnerabilities with a demonstrated impact
on Glassbox.

Ordinary retrieval mistakes, feature requests, and non-security bugs belong in
[public issues](https://github.com/dutta14/glassbox/issues), with synthetic
examples. When uncertain whether an issue exposes private content or permits
unauthorized actions, use the private channel.

## Response and disclosure

Maintainers will triage the report, request details if needed, and coordinate
remediation and disclosure through the private advisory. This is a
volunteer-maintained project with no guaranteed response time or paid bug
bounty. Please agree on public disclosure timing with the maintainers and avoid
publishing sensitive details while a report is being investigated.

## Local data and network boundaries

Glassbox stores notes in a user-selected folder where the browser supports it,
or in browser-local storage. Local storage is not an encryption or backup
guarantee: access depends on your device, browser profile, granted permissions,
and any folder-sync tools you choose separately.

Retrieval runs locally without a hosted model. This does not mean every action
in the browser is network-free: remote images or links in notes may contact
external sites, and the hosted application must be downloaded. Avoid loading
untrusted content and use separate backups for important writing.
