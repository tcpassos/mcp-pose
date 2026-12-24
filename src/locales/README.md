# Texts of the page

One table for each language, named by its [BCP 47](https://www.rfc-editor.org/info/bcp47) tag. To add a
language, copy `en.json`, translate the values, and add the file to `TABLES` in `src/core/i18n.ts`. The words
between braces are filled in by the page and stay as they are. `npm test` checks that no key is missing.
