// SPDX-License-Identifier: MIT
// Text of the functions that run in the site's own pages. They are kept as text because the bundler would rewrite
// functions, and a page has none of the helpers it adds. Each takes one JSON argument and answers JSON.

/**
 * Records the answers the site's reader gets for the chapter `chapterId`, without changing them, and holds its page
 * requests: the address of a page may work only once, and the server is who fetches the pages.
 */
export const WATCH_READER = String.raw`({ chapterId }) => {
  const seen = { attempts: [], access: null };
  const flags = ['requiresTurnstile', 'interactivePending', 'readerRestartLimited', 'readerChapterQuotaLimited'];

  window.__chapterReader = seen;

  const note = (address, status, text, asked) => {
    try {
      if (new URL(address, location.href).pathname !== '/api/reader/chapter/access') return;
      if (asked.chapterId !== undefined && String(asked.chapterId) !== chapterId) return;
      const body = JSON.parse(text);
      const attempt = { status, opened: status === 200 && Boolean(body.chapter) };

      if (attempt.opened) {
        seen.access = body;
      } else {
        for (const flag of flags) if (body[flag] === true) attempt[flag] = true;
        if (typeof body.retryAfterSeconds === 'number') attempt.retryAfterSeconds = body.retryAfterSeconds;
        if (typeof body.error === 'string') attempt.error = body.error.slice(0, 300);
      }

      seen.attempts.push(attempt);
    } catch {
      // Watching never disturbs the reader.
    }
  };
  const askedBy = async (input, init) => {
    try {
      return JSON.parse(input instanceof Request ? await input.clone().text() : init.body) ?? {};
    } catch {
      return {};
    }
  };
  const request = window.fetch;

  window.fetch = async function (input, init) {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);

    if (
      url.origin === location.origin &&
      (/^\/api\/[A-Za-z0-9_-]{43}$/.test(url.pathname) || /^\/api\/reader\/chapter\/[^/]+\/[^/]+\/page\/\d+$/.test(url.pathname))
    ) {
      return new Promise(() => {});
    }

    if (url.pathname !== '/api/reader/chapter/access') return request.apply(this, arguments);
    const asked = askedBy(input, init);
    const response = await request.apply(this, arguments);
    const copy = response.clone();

    Promise.all([copy.text(), asked]).then(
      ([text, body]) => note(url.href, copy.status, text, body),
      () => {},
    );

    return response;
  };

  const { open } = XMLHttpRequest.prototype;

  XMLHttpRequest.prototype.open = function () {
    this.addEventListener('load', () => {
      const text =
        this.responseType === '' || this.responseType === 'text'
          ? this.responseText
          : this.responseType === 'json'
            ? JSON.stringify(this.response)
            : '';

      note(this.responseURL, this.status, text, {});
    });

    return open.apply(this, arguments);
  };

  return true;
}`;

/**
 * Opens the chapter at `path` by its link in the page of the work, as a visitor does, clicking until the page moves: an
 * advertisement of the site swallows the first click. Answers `OPENED`, `NO_LINK` or `NOT_OPENED`.
 */
export const OPEN_CHAPTER = String.raw`async ({ path, waitMs, clicks, clickMs }) => {
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const pathOf = (link) => {
    try {
      return decodeURIComponent(new URL(link.href, location.href).pathname);
    } catch {
      return '';
    }
  };
  const find = () => [...document.querySelectorAll('a[href]')].find((link) => pathOf(link) === path && link.getClientRects().length);
  const until = Date.now() + waitMs;
  let link = find();

  while (!link && Date.now() < until) {
    await pause(250);
    link = find();
  }

  if (!link) return 'NO_LINK';
  const start = location.pathname;
  let leaving = false;

  addEventListener('beforeunload', () => (leaving = true));
  addEventListener('pagehide', () => (leaving = true));

  for (let click = 0; click < clicks; click++) {
    const target = find() ?? link;

    target.removeAttribute('target');
    setTimeout(() => target.click(), 0);

    for (const end = Date.now() + clickMs; Date.now() < end; ) {
      await pause(100);
      if (leaving || location.pathname !== start || window.__chapterReader.attempts.length) return 'OPENED';
    }
  }

  return 'NOT_OPENED';
}`;

/**
 * Waits until the reader has an answer: the chapter, a refusal or, past the first `past` answers, another request for
 * the check. `watched` is false when the page was replaced since it was watched.
 */
export const READER_ANSWERS = String.raw`async ({ waitMs, past }) => {
  const until = Date.now() + waitMs;

  for (;;) {
    const seen = window.__chapterReader;

    if (!seen) return { watched: false, attempts: [] };
    const last = seen.attempts.at(-1);
    const asks = last && last.requiresTurnstile && !last.interactivePending;

    if ((last && (!asks || seen.attempts.length > past)) || Date.now() >= until) return { watched: true, attempts: seen.attempts };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}`;

/** The access answer the reader opened the chapter with. It authorizes the pages, so it never goes to a log or an error. */
export const TAKE_ACCESS = '() => window.__chapterReader?.access ?? null';
