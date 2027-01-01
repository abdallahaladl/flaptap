/**
 * Reads the objects of a JSON list one by one while the model is still writing it, so each item can be shown
 * the moment it is complete. Accepts {"anything":[{…},{…}]} and a bare [{…},{…}], with or without a code fence.
 * Every character is looked at once, however long the answer gets.
 */
export class JsonItemStream {
  private readonly open: string[] = [];
  private head = '';
  private item = '';
  private reading = false;
  private inString = false;
  private escaped = false;
  private begun = false;
  private listed = false;
  private ended = false;

  /** True once the list itself has arrived, even when it is empty. */
  get started(): boolean {
    return this.listed;
  }

  /** False when the answer stopped before its closing bracket, so the last items are missing. */
  get complete(): boolean {
    return this.ended;
  }

  push(chunk: string): any[] {
    let text = String(chunk || '');
    if (!this.begun) {
      this.head += text;
      // Some models think out loud first; braces in there are not the answer.
      if (/^\s*<(think|thinking|reasoning)>/i.test(this.head)) {
        const close = /<\/(think|thinking|reasoning)>/i.exec(this.head);
        if (!close) return [];
        this.head = this.head.slice(close.index + close[0].length);
      }
      const from = this.head.search(/[{[]/);
      if (from < 0) return [];
      text = this.head.slice(from);
      this.head = '';
      this.begun = true;
    }

    const items: any[] = [];
    for (const ch of text) {
      if (this.ended) break;
      if (this.reading) this.item += ch;
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (ch === '\\') this.escaped = true;
        else if (ch === '"') this.inString = false;
        continue;
      }
      if (ch === '"') this.inString = true;
      else if (ch === '{' || ch === '[') {
        if (ch === '{' && !this.reading && this.insideList()) {
          this.reading = true;
          this.item = ch;
        }
        this.open.push(ch);
        if (!this.listed && this.insideList()) this.listed = true;
      } else if (ch === '}' || ch === ']') {
        this.open.pop();
        if (this.reading && ch === '}' && this.insideList()) {
          const parsed = parseLoose(this.item);
          if (parsed) items.push(parsed);
          this.reading = false;
          this.item = '';
        }
        if (this.open.length === 0) this.ended = true;
      }
    }
    return items;
  }

  /** The list sits at the root or directly inside the root object. */
  private insideList(): boolean {
    const path = this.open.join('');
    return path === '[' || path === '{[';
  }
}

function parseLoose(text: string): any {
  for (const candidate of [text, text.replace(/,\s*([\]}])/g, '$1').replace(/[\u0000-\u001f]/g, ' ')]) {
    try {
      return JSON.parse(candidate);
    } catch {}
  }
  return null;
}
