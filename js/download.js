// Downloads for the Earth page. One that goes quiet is started again once, so that a
// connection that hangs cannot hold up the page. A slow one that keeps moving is left
// alone, however long it takes.

export const QUIET_MS = 12000;

export async function download(path, options = {}, quiet = QUIET_MS) {
  for (let attempt = 1; ; attempt += 1) {
    const control = new AbortController();
    let timer = 0;
    const heard = () => {
      clearTimeout(timer);
      timer = setTimeout(() => control.abort(), quiet);
    };
    try {
      heard();
      const response = await fetch(path, { ...options, signal: control.signal });
      // The server has answered. Asking again would get the same answer.
      if (!response.ok) throw Object.assign(new Error(`${path}: ${response.status}`), { final: true });
      const parts = [];
      const reader = response.body.getReader();
      for (;;) {
        heard();
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
      }
      return new Blob(parts, { type: response.headers.get("content-type") || "" });
    } catch (error) {
      if (error.final || attempt === 2) throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

export const downloadJson = async (path, quiet) => JSON.parse(await (await download(path, { cache: "no-cache" }, quiet)).text());
