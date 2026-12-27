# Security policy

Kreditožrouti is a student project run by volunteers in their free time. There is no bounty and no guaranteed response time,
but we read every report and fix what puts people at risk first.

## Report a vulnerability

Write to [support@kreditozrouti.cz](mailto:support@kreditozrouti.cz), in Czech or English. Please do not open a public issue,
and do not publish the details before a fix is out.

It helps to know what an attacker can do, how to repeat it (address, request, expected and real answer), and whether you saw
data of other people. Do not send us such data; say only where it was.

We will tell you whether we can confirm it, and when it is fixed. If you wish, we will name you in the release notes.

## In scope

- `kreditozrouti.cz` with its API (`/api`, `/v1`), its MCP server (`/mcp`) and shared timetables and calendars
- the code, workflows and container images of this repository

Only the version that runs on the website is supported; there are no older versions with fixes.

## Out of scope

- InSIS and other systems of the university, Studolog, Cloudflare, GitHub and Discord. Report to them directly.
- Missing headers, versions or best practices without a way to misuse them
- Reports of a scanner that nobody has checked

## While testing

- Use your own timetables and links. Stop as soon as you see data of somebody else.
- No load tests, no denial of service, no mass requests: students plan their semester on the same server, and some requests
  make us ask InSIS.
- No phishing or other tricks on people, no access to accounts or devices of the team.

We will not take legal steps against somebody who follows these rules in good faith. We cannot speak for the university or for
other services.
