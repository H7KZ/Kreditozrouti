# Student help

The published guide is maintained in [`apps/web/src/pages/docs/`](../../apps/web/src/pages/docs/): [English](../../apps/web/src/pages/docs/en/getting-started.md) and [Czech](../../apps/web/src/pages/docs/cs/getting-started.md). Update both languages when a student-facing flow changes. For enrollment rules and current course details, refer students to InSIS.

## Writing a page

- Each page exists in both languages under the same name, with the same sections in the same order. A new page also needs an entry in [`sitemap.xml`](../../apps/web/public/sitemap.xml).
- Front matter: `title` (menu and browser tab), `description` (search results and link previews, without a colon followed by a space), `order`, and `section` for a page that belongs to a group in the menu.
- Headings get an address from their words, in lower case and without accents: `## Další filtry` is `#dalsi-filtry`. Renaming a heading breaks links people have saved, so do it only for a reason.
- Link to other pages by their full address: `/docs/cs/faq#kdo-vidi-muj-rozvrh`.
- A page with six sections or more shows a list of them above the first one.
- Bold text is the exact name of something on the screen. Bold that only opens a paragraph ends with a period or a colon.

`apps/web/guideMarkdown.ts` turns the pages into HTML during the build. `guide.test.ts` in `apps/web/src/components/docs/` checks the links, sections, headings, languages, the sitemap, and the English names of buttons.
