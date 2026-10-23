/**
 * Allowlist HTML sanitizer for block content.
 *
 * The editor renders block.text as innerHTML, so persisted data, imported files
 * and pasted content must never be trusted. Only the inline formatting the
 * editor supports survives: b/strong, i/em, u, s/strike/del, br and a[href] with
 * http(s) URLs. Everything else is unwrapped (its text is kept) except a small
 * set of executable/embedding elements which are removed entirely.
 */

/** Removed together with their content — scripts, embeds and form controls. */
const DROP_WITH_CONTENT = new Set([
  "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "BASE",
  "TEMPLATE", "NOSCRIPT", "SVG", "MATH", "CANVAS", "AUDIO", "VIDEO",
  "SOURCE", "TRACK", "FORM", "BUTTON", "INPUT", "SELECT", "TEXTAREA",
]);

/** Kept, with all attributes stripped except a safe href on anchors. */
const KEEP = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "BR", "A"]);

export function sanitizeHtml(html: string): string {
  if (typeof html !== "string" || !html) return "";
  if (typeof window === "undefined" || typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(html, "text/html");

  const clean = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? "");
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.tagName;
    if (DROP_WITH_CONTENT.has(tag)) return null;
    if (!KEEP.has(tag)) {
      const frag = doc.createDocumentFragment();
      for (const child of [...el.childNodes]) {
        const c = clean(child);
        if (c) frag.append(c);
      }
      return frag;
    }
    if (tag === "A") {
      const href = el.getAttribute("href") ?? "";
      if (!/^https?:\/\//i.test(href)) {
        // unsafe or missing href: keep the link text only
        const frag = doc.createDocumentFragment();
        for (const child of [...el.childNodes]) {
          const c = clean(child);
          if (c) frag.append(c);
        }
        return frag;
      }
      const a = doc.createElement("a");
      a.setAttribute("href", href);
      a.setAttribute("rel", "noopener noreferrer");
      for (const child of [...el.childNodes]) {
        const c = clean(child);
        if (c) a.append(c);
      }
      return a;
    }
    const out = doc.createElement(tag.toLowerCase());
    for (const child of [...el.childNodes]) {
      const c = clean(child);
      if (c) out.append(c);
    }
    return out;
  };

  const out = doc.createElement("div");
  for (const child of [...doc.body.childNodes]) {
    const c = clean(child);
    if (c) out.append(c);
  }
  return out.innerHTML;
}
