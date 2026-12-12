/**
 * Text parser of Keiyoushi extension declarations. It never runs Gradle: it reads the declarative
 * `build.gradle.kts` DSL (`keiyoushi { name; source { ... } }`) and, for historical revisions, the older
 * Groovy `ext { extName ... }` files with Kotlin `name`/`lang`/`id`/`versionId` literals. Constructions it
 * cannot interpret are reported, never guessed.
 */

/** Kotlin string literal content with `\uXXXX`, `\"`, `\\` and `\$` escapes decoded. */
export const kotlinString = (value) =>
  value?.replace(/\\u([0-9a-fA-F]{4})|\\(["\\$'])/g, (_, hex, escaped) => (hex ? String.fromCharCode(parseInt(hex, 16)) : escaped));
const stringValue = (block, key) => kotlinString(block.match(new RegExp(`^\\s*${key}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'm'))?.[1]);
const numberValue = (block, key) => block.match(new RegExp(`^\\s*${key}\\s*=\\s*(-?\\d+)L?\\b`, 'm'))?.[1];

/** Bodies of every `<opener> {` block, with the offset where each starts. */
function blocks(text, opener) {
  const found = [];
  const pattern = new RegExp(`\\b${opener}\\s*\\{`, 'g');

  for (const match of text.matchAll(pattern)) {
    let depth = 1;
    let index = match.index + match[0].length;

    while (depth > 0 && index < text.length) {
      if (text[index] === '{') depth++;
      else if (text[index] === '}') depth--;
      index++;
    }

    found.push({ start: match.index, body: text.slice(match.index + match[0].length, index - 1) });
  }

  return found;
}

/**
 * Parses a declarative `build.gradle.kts`. Returns `{ name, versionCode, theme, sources, uninterpreted }` where each
 * source is `{ name, lang, baseUrl, id, versionId }` with `name` defaulting to the extension name.
 */
export function parseExtensionKts(text) {
  const head = text.split(/\bsource\s*\{/)[0];
  const extension = {
    name: stringValue(head, 'name'),
    versionCode: Number(numberValue(head, 'versionCode') ?? 0) || undefined,
    theme: text.match(/\btheme\s*=\s*"([\w.]+)"/)?.[1],
    sources: [],
    uninterpreted: [],
  };

  for (const { start, body } of blocks(text, 'source')) {
    const explicitLang = stringValue(body, 'lang');
    let langs = explicitLang ? [explicitLang] : [];

    if (!explicitLang) {
      const loops = [...text.slice(0, start).matchAll(/listOf\(([^)]*)\)\s*\.forEach/g)];

      if (loops.length) langs = [...loops.at(-1)[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    }

    if (langs.length === 0) extension.uninterpreted.push('source without a literal lang');
    if (/\bbaseUrl\s*\{/.test(body)) extension.uninterpreted.push('baseUrl mirrors');
    if (/\b(if|when)\s*\(/.test(body)) extension.uninterpreted.push('conditional source declaration');

    for (const lang of langs) {
      extension.sources.push({
        name: stringValue(body, 'name') ?? extension.name,
        lang,
        baseUrl: stringValue(body, 'baseUrl') ?? body.match(/mirrors\(\s*"([^"]+)"/)?.[1],
        id: numberValue(body, 'id'),
        versionId: Number(numberValue(body, 'versionId') ?? 1),
      });
    }
  }

  return extension;
}

/**
 * Candidate identities of a historical extension (old Groovy `build.gradle` plus Kotlin files). Returns every
 * name, lang, versionId and explicit id literal found, for matching against wanted IDs; never a single guess.
 */
export function legacyCandidates(directory, files) {
  const names = new Set();
  const langs = new Set();
  const versions = new Set([1]);
  const ids = new Set();
  let theme;
  let baseUrl;

  for (const [path, text] of files) {
    if (/build\.gradle(\.kts)?$/.test(path)) {
      const kts = parseExtensionKts(text);

      for (const source of kts.sources) {
        if (source.name) names.add(source.name);
        langs.add(source.lang);
        versions.add(source.versionId);

        if (source.id) ids.add(source.id);
        baseUrl ??= source.baseUrl;
      }

      if (kts.name) names.add(kts.name);
      theme ??= kts.theme;
      const extName = text.match(/extName\s*=\s*['"]([^'"]+)['"]/)?.[1];

      if (extName) names.add(extName);
      theme ??= text.match(/themePkg\s*=\s*['"]([\w.]+)['"]/)?.[1];
      baseUrl ??= text.match(/baseUrl\s*=\s*['"]([^'"]+)['"]/)?.[1];
    } else {
      for (const match of text.matchAll(/override\s+val\s+name(?:\s*:\s*String)?\s*=\s*"([^"]+)"/g)) names.add(match[1]);

      for (const match of text.matchAll(/override\s+val\s+lang(?:\s*:\s*String)?\s*=\s*"([^"]+)"/g)) langs.add(match[1]);

      for (const match of text.matchAll(/override\s+val\s+versionId(?:\s*:\s*Int)?\s*=\s*(\d+)/g)) versions.add(Number(match[1]));

      for (const match of text.matchAll(/override\s+val\s+id(?:\s*:\s*Long)?\s*=\s*(-?\d+)L?\b/g)) ids.add(match[1]);

      // ID tables of factories, such as `"pt-br" to 8729626158695297897`.
      for (const match of text.matchAll(/"[\w-]+"\s+to\s+(-?\d{6,19})L?\b/g)) ids.add(match[1]);

      // Multisrc constructors such as Madara("Name", "https://…", "pt-BR", …).
      for (const match of text.matchAll(/:\s*\w+\(\s*"([^"]+)",\s*"(https?:[^"]+)",\s*"([\w-]+)"/g)) {
        names.add(match[1]);
        baseUrl ??= match[2];
        langs.add(match[3]);
      }
    }
  }

  const folderLang = directory.split('/')[1];

  if (langs.size === 0 && folderLang) {
    langs.add(folderLang);

    if (folderLang === 'pt') langs.add('pt-BR');
  }

  return { names: [...names], langs: [...langs], versions: [...versions], ids: [...ids], theme, baseUrl };
}
