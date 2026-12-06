const SVG_NS = "http://www.w3.org/2000/svg";

function camelToKebab(str) {
  return str.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function kebabToCamel(str) {
  return str.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

class ShimEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.cancelable = Boolean(init.cancelable);
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.target = init.target ?? null;
    this.currentTarget = init.currentTarget ?? null;
    for (const [k, v] of Object.entries(init)) {
      if (!(k in this)) {
        this[k] = v;
      }
    }
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this.propagationStopped = true;
  }
}

class ShimStyle {
  constructor(owner) {
    this._owner = owner;
    this._props = new Map();
  }
  setProperty(name, value) {
    if (value === null || value === undefined || value === "") {
      this._props.delete(name);
    } else {
      this._props.set(name, String(value));
    }
  }
  getPropertyValue(name) {
    return this._props.get(name) ?? "";
  }
  removeProperty(name) {
    const prev = this._props.get(name) ?? "";
    this._props.delete(name);
    return prev;
  }
}

class ShimClassList {
  constructor(el) {
    this._el = el;
  }
  _tokens() {
    const raw = this._el.getAttribute("class") || "";
    return raw.split(/\s+/).filter(Boolean);
  }
  _save(tokens) {
    this._el.setAttribute("class", tokens.join(" "));
  }
  add(...names) {
    const set = new Set(this._tokens());
    for (const n of names) {
      if (n) set.add(n);
    }
    this._save([...set]);
  }
  remove(...names) {
    const rm = new Set(names);
    this._save(this._tokens().filter((t) => !rm.has(t)));
  }
  contains(name) {
    return this._tokens().includes(name);
  }
  toggle(name, force) {
    const has = this.contains(name);
    const shouldAdd = force === undefined ? !has : Boolean(force);
    if (shouldAdd) {
      this.add(name);
    } else {
      this.remove(name);
    }
    return shouldAdd;
  }
}

class ShimNode {
  constructor(nodeType, nodeName) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.parentNode = null;
    this.childNodes = [];
    this.ownerDocument = null;
    this._listeners = new Map();
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? this.parentNode.childNodes[idx + 1] ?? null : null;
  }
  get previousSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? this.parentNode.childNodes[idx - 1] ?? null : null;
  }
  appendChild(child) {
    return this.insertBefore(child, null);
  }
  insertBefore(newChild, refChild) {
    if (newChild.nodeType === 11) {
      const items = [...newChild.childNodes];
      for (const item of items) {
        this.insertBefore(item, refChild);
      }
      return newChild;
    }
    if (newChild.parentNode) {
      newChild.parentNode.removeChild(newChild);
    }
    newChild.parentNode = this;
    newChild.ownerDocument = this.ownerDocument;
    if (!refChild) {
      this.childNodes.push(newChild);
    } else {
      const idx = this.childNodes.indexOf(refChild);
      if (idx >= 0) {
        this.childNodes.splice(idx, 0, newChild);
      } else {
        this.childNodes.push(newChild);
      }
    }
    return newChild;
  }
  removeChild(child) {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }
  replaceChild(newChild, oldChild) {
    this.insertBefore(newChild, oldChild);
    return this.removeChild(oldChild);
  }
  addEventListener(type, fn, options = false) {
    if (typeof fn !== "function") return;
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    const list = this._listeners.get(type);
    if (!list.some((item) => item.fn === fn && item.capture === capture)) {
      list.push({ fn, capture });
    }
  }
  removeEventListener(type, fn, options = false) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    const list = this._listeners.get(type);
    if (!list) return;
    this._listeners.set(
      type,
      list.filter((item) => !(item.fn === fn && item.capture === capture)),
    );
  }
  dispatchEvent(event) {
    if (!event.target) event.target = this;
    const path = [];
    let cur = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    // Capture phase (root -> target)
    for (let i = path.length - 1; i >= 0; i--) {
      if (event.propagationStopped) break;
      const node = path[i];
      event.currentTarget = node;
      const list = node._listeners?.get(event.type);
      if (list) {
        for (const item of [...list]) {
          if (item.capture) item.fn.call(node, event);
        }
      }
    }
    // Bubble phase (target -> root)
    for (let i = 0; i < path.length; i++) {
      if (event.propagationStopped) break;
      if (i > 0 && !event.bubbles) break;
      const node = path[i];
      event.currentTarget = node;
      const list = node._listeners?.get(event.type);
      if (list) {
        for (const item of [...list]) {
          if (!item.capture) item.fn.call(node, event);
        }
      }
    }
    return !event.defaultPrevented;
  }
  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  get textContent() {
    if (this.nodeType === 3 || this.nodeType === 8) {
      return this.nodeValue ?? "";
    }
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(val) {
    if (this.nodeType === 3 || this.nodeType === 8) {
      this.nodeValue = String(val ?? "");
      return;
    }
    for (const c of [...this.childNodes]) {
      c.parentNode = null;
    }
    this.childNodes = [];
    if (val !== null && val !== undefined && String(val) !== "") {
      const t = new ShimText(String(val));
      t.ownerDocument = this.ownerDocument;
      this.appendChild(t);
    }
  }
}

class ShimText extends ShimNode {
  constructor(text) {
    super(3, "#text");
    this.nodeValue = String(text ?? "");
  }
  get data() {
    return this.nodeValue;
  }
  set data(v) {
    this.nodeValue = String(v ?? "");
  }
}

class ShimComment extends ShimNode {
  constructor(text) {
    super(8, "#comment");
    this.nodeValue = String(text ?? "");
  }
}

function splitSelectorParts(selector) {
  const parts = [];
  let cur = "";
  let bracketDepth = 0;
  let quote = null;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      cur += ch;
      if (ch === quote && selector[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "[") bracketDepth++;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    if (/\s/.test(ch) && bracketDepth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function matchesSimpleSelector(el, selector) {
  if (!el || el.nodeType !== 1) return false;
  let rest = selector.trim();
  if (!rest) return false;

  // Handle descendant combinators by matching right-most and walking ancestors
  const parts = splitSelectorParts(rest);
  if (parts.length > 1) {
    const tail = parts[parts.length - 1];
    if (!matchesSimpleSelector(el, tail)) return false;
    let cur = el.parentNode;
    const prefix = parts.slice(0, -1).join(" ");
    while (cur && cur.nodeType === 1) {
      if (matchesSimpleSelector(cur, prefix)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  // Attribute selectors [attr], [attr="val"], [attr*="val"], [attr^="val"]
  const attrMatches = [
    ...rest.matchAll(/\[([^\]=*^$]+)(?:(\*|\^|\$)?="([^"]*)")?\]/g),
  ];
  rest = rest.replace(/\[[^\]]+\]/g, "");
  for (const m of attrMatches) {
    const attrName = m[1];
    const op = m[2];
    const attrVal = m[3];
    if (!el.hasAttribute(attrName)) return false;
    if (attrVal !== undefined) {
      const actual = el.getAttribute(attrName) ?? "";
      if (op === "*" && !actual.includes(attrVal)) return false;
      if (op === "^" && !actual.startsWith(attrVal)) return false;
      if (op === "$" && !actual.endsWith(attrVal)) return false;
      if (!op && actual !== attrVal) return false;
    }
  }

  // ID selector
  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    rest = rest.replace(/#[a-zA-Z0-9_-]+/, "");
    if (el.getAttribute("id") !== idMatch[1]) return false;
  }

  // Class selectors
  const classMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, "");
  for (const m of classMatches) {
    if (!el.classList.contains(m[1])) return false;
  }

  // Tag selector
  if (rest && rest !== "*") {
    if (el.tagName.toLowerCase() !== rest.toLowerCase()) return false;
  }
  return true;
}

class ShimElement extends ShimNode {
  constructor(tagName, namespaceURI = null) {
    super(1, namespaceURI ? tagName : tagName.toUpperCase());
    this.tagName = namespaceURI ? tagName : tagName.toUpperCase();
    this.namespaceURI = namespaceURI;
    this._attrs = new Map();
    this.style = new ShimStyle(this);
    this.classList = new ShimClassList(this);
    this._value = "";
    this._disabled = false;
    this._checked = false;
    this.scrollTop = 0;
    this.scrollHeight = 100;
    this.clientHeight = 100;

    this.dataset = new Proxy(
      {},
      {
        get: (_, prop) => {
          if (typeof prop !== "string") return undefined;
          return this.getAttribute(`data-${camelToKebab(prop)}`) ?? undefined;
        },
        set: (_, prop, val) => {
          if (typeof prop !== "string") return false;
          this.setAttribute(`data-${camelToKebab(prop)}`, String(val));
          return true;
        },
        deleteProperty: (_, prop) => {
          if (typeof prop !== "string") return false;
          this.removeAttribute(`data-${camelToKebab(prop)}`);
          return true;
        },
        ownKeys: () => {
          const keys = [];
          for (const k of this._attrs.keys()) {
            if (k.startsWith("data-")) keys.push(kebabToCamel(k.slice(5)));
          }
          return keys;
        },
        getOwnPropertyDescriptor: (_, prop) => {
          if (typeof prop !== "string") return undefined;
          const attr = `data-${camelToKebab(prop)}`;
          if (!this._attrs.has(attr)) return undefined;
          return {
            enumerable: true,
            configurable: true,
            value: this._attrs.get(attr),
          };
        },
      },
    );
  }

  get className() {
    return this.getAttribute("class") ?? "";
  }
  set className(val) {
    this.setAttribute("class", String(val ?? ""));
  }
  get id() {
    return this.getAttribute("id") ?? "";
  }
  set id(val) {
    this.setAttribute("id", String(val ?? ""));
  }
  get type() {
    return this.getAttribute("type") ?? (this.tagName === "BUTTON" ? "submit" : "text");
  }
  set type(val) {
    this.setAttribute("type", String(val));
  }
  get value() {
    if (this.tagName === "SELECT") {
      const opts = this.options ?? [];
      const sel = opts.find((o) => o.selected);
      return sel ? sel.value : (opts[0]?.value ?? this._value);
    }
    if (this.tagName === "OPTION") {
      return this._attrs.has("value") ? this._attrs.get("value") : this.textContent;
    }
    return this._value;
  }
  set value(val) {
    this._value = String(val ?? "");
    if (this.tagName === "SELECT") {
      for (const opt of this.options ?? []) {
        opt.selected = opt.value === this._value;
      }
      return;
    }
    this.setAttribute("value", this._value);
  }
  get disabled() {
    return this._disabled || this.hasAttribute("disabled");
  }
  set disabled(val) {
    this._disabled = Boolean(val);
    if (this._disabled) {
      this.setAttribute("disabled", "");
    } else {
      this.removeAttribute("disabled");
    }
  }
  get checked() {
    return this._checked || this.hasAttribute("checked");
  }
  set checked(val) {
    this._checked = Boolean(val);
  }
  get options() {
    if (this.tagName === "SELECT") {
      return this.childNodes.filter((c) => c.nodeType === 1 && c.tagName === "OPTION");
    }
    return undefined;
  }
  get length() {
    if (this.tagName === "SELECT") {
      return this.options.length;
    }
    return undefined;
  }
  get selected() {
    return Boolean(this._selected);
  }
  set selected(val) {
    this._selected = Boolean(val);
    if (this._selected && this.tagName === "OPTION" && this.parentNode?.tagName === "SELECT") {
      for (const sibling of this.parentNode.options ?? []) {
        if (sibling !== this) sibling._selected = false;
      }
    }
  }
  get styleSheet() {
    return null;
  }

  setAttribute(name, value) {
    const str = String(value);
    this._attrs.set(name, str);
    if (name === "value") this._value = str;
    if (name === "disabled") this._disabled = true;
  }
  setAttributeNS(_, name, value) {
    this.setAttribute(name, value);
  }
  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }
  hasAttribute(name) {
    return this._attrs.has(name);
  }
  removeAttribute(name) {
    this._attrs.delete(name);
    if (name === "disabled") this._disabled = false;
  }
  focus() {
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }
  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
  }
  click() {
    if (this.disabled) return;
    this.dispatchEvent(new ShimEvent("click", { bubbles: true, cancelable: true }));
  }
  scrollIntoView() {}

  querySelectorAll(selector) {
    const selectors = selector.split(",").map((s) => s.trim()).filter(Boolean);
    const out = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (selectors.some((sel) => matchesSimpleSelector(child, sel))) {
            out.push(child);
          }
          walk(child);
        }
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  set innerHTML(html) {
    for (const c of [...this.childNodes]) c.parentNode = null;
    this.childNodes = [];
    if (html && String(html).trim()) {
      const t = new ShimText(String(html));
      t.ownerDocument = this.ownerDocument;
      this.appendChild(t);
    }
  }
  get innerHTML() {
    return this.childNodes
      .map((c) => {
        if (c.nodeType === 3) return c.nodeValue;
        if (c.nodeType === 8) return `<!--${c.nodeValue}-->`;
        if (c.nodeType === 1) return c.outerHTML;
        return "";
      })
      .join("");
  }
  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    const attrs = [...this._attrs.entries()]
      .map(([k, v]) => (v === "" ? k : `${k}="${v.replace(/"/g, "&quot;")}"`))
      .join(" ");
    const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
    if (tag === "input" || tag === "img" || tag === "br" || tag === "hr") {
      return open;
    }
    return `${open}${this.innerHTML}</${tag}>`;
  }
}

export function createDomEnvironment(options = {}) {
  const doc = new ShimNode(9, "#document");
  doc.ownerDocument = doc;
  const html = new ShimElement("html");
  const head = new ShimElement("head");
  const body = new ShimElement("body");
  html.ownerDocument = doc;
  head.ownerDocument = doc;
  body.ownerDocument = doc;
  html.appendChild(head);
  html.appendChild(body);
  doc.childNodes = [html];
  doc.documentElement = html;
  doc.head = head;
  doc.body = body;
  doc.activeElement = body;
  doc.oninput = null;
  doc.onchange = null;
  doc.onsubmit = null;
  doc.onkeydown = null;

  doc.createElement = (tag) => {
    const el = new ShimElement(tag);
    el.ownerDocument = doc;
    return el;
  };
  doc.createElementNS = (ns, tag) => {
    const el = new ShimElement(tag, ns === SVG_NS ? ns : null);
    el.ownerDocument = doc;
    return el;
  };
  doc.createTextNode = (text) => {
    const t = new ShimText(text);
    t.ownerDocument = doc;
    return t;
  };
  doc.createComment = (text) => {
    const c = new ShimComment(text);
    c.ownerDocument = doc;
    return c;
  };
  doc.createDocumentFragment = () => {
    const frag = new ShimNode(11, "#document-fragment");
    frag.ownerDocument = doc;
    return frag;
  };
  doc.createEvent = () => new ShimEvent("Event");
  doc.querySelector = (sel) => html.querySelector(sel);
  doc.querySelectorAll = (sel) => html.querySelectorAll(sel);
  doc.getElementById = (id) => html.querySelector(`#${id}`);

  let prefersLight = Boolean(options.prefersLight);
  const mediaListeners = new Set();
  const mediaQueryList = {
    media: "(prefers-color-scheme: light)",
    get matches() {
      return prefersLight;
    },
    addEventListener(type, fn) {
      if (type === "change" && typeof fn === "function") mediaListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "change") mediaListeners.delete(fn);
    },
    dispatchChange(next) {
      prefersLight = Boolean(next);
      const evt = { matches: prefersLight, media: this.media };
      for (const fn of [...mediaListeners]) fn(evt);
    },
  };

  let nextRafId = 1;
  const rafTimers = new Map();
  const windowListeners = new Map();

  const clipboardLog = [];
  let clipboardFail = false;

  const win = {
    document: doc,
    navigator: {
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0",
      clipboard: {
        async writeText(text) {
          if (clipboardFail) {
            throw new Error("Clipboard write blocked");
          }
          clipboardLog.push(String(text));
        },
      },
    },
    matchMedia(query) {
      if (query === "(prefers-color-scheme: light)") return mediaQueryList;
      return {
        media: query,
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      const t = setTimeout(() => {
        rafTimers.delete(id);
        cb(Date.now());
      }, 0);
      rafTimers.set(id, t);
      return id;
    },
    cancelAnimationFrame(id) {
      const t = rafTimers.get(id);
      if (t) {
        clearTimeout(t);
        rafTimers.delete(id);
      }
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = windowListeners.get(event.type);
      if (set) {
        for (const fn of [...set]) fn(event);
      }
      return !event.defaultPrevented;
    },
    location: { search: options.search ?? "" },
    Event: ShimEvent,
    KeyboardEvent: ShimEvent,
    MouseEvent: ShimEvent,
    HTMLElement: ShimElement,
    HTMLInputElement: ShimElement,
    HTMLTextAreaElement: ShimElement,
    HTMLButtonElement: ShimElement,
    HTMLSelectElement: ShimElement,
    HTMLOptionElement: ShimElement,
    HTMLFormElement: ShimElement,
    HTMLIFrameElement: class HTMLIFrameElement extends ShimElement {},
    SVGElement: ShimElement,
    Element: ShimElement,
    Node: ShimNode,
    Text: ShimText,
    Comment: ShimComment,
    getComputedStyle: () => ({
      getPropertyValue: () => "",
    }),
  };
  doc.defaultView = win;

  function installGlobals() {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.window = win;
    globalThis.document = doc;
    globalThis.Element = ShimElement;
    globalThis.HTMLElement = ShimElement;
    globalThis.HTMLInputElement = ShimElement;
    globalThis.HTMLTextAreaElement = ShimElement;
    globalThis.HTMLButtonElement = ShimElement;
    globalThis.HTMLSelectElement = ShimElement;
    globalThis.HTMLOptionElement = ShimElement;
    globalThis.HTMLFormElement = ShimElement;
    globalThis.HTMLIFrameElement = win.HTMLIFrameElement;
    globalThis.SVGElement = ShimElement;
    globalThis.Node = ShimNode;
    globalThis.Text = ShimText;
    globalThis.Comment = ShimComment;
    globalThis.Event = ShimEvent;
    globalThis.KeyboardEvent = ShimEvent;
    globalThis.MouseEvent = ShimEvent;
    globalThis.getComputedStyle = win.getComputedStyle;
    Object.defineProperty(globalThis, "navigator", {
      value: win.navigator,
      configurable: true,
      writable: true,
    });
  }

  return {
    window: win,
    document: doc,
    mediaQueryList,
    clipboardLog,
    setClipboardFail(v) {
      clipboardFail = Boolean(v);
    },
    installGlobals,
    createEvent: (type, init) => new ShimEvent(type, init),
    setElementValue(el, value) {
      const desc = Object.getOwnPropertyDescriptor(ShimElement.prototype, "value");
      desc.set.call(el, String(value));
      el.dispatchEvent(new ShimEvent("input", { bubbles: true, cancelable: true }));
      el.dispatchEvent(new ShimEvent("change", { bubbles: true, cancelable: true }));
    },
    dispatchKeyDown(el, keyInit = {}) {
      const evt = new ShimEvent("keydown", {
        bubbles: true,
        cancelable: true,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        isComposing: false,
        ...keyInit,
      });
      el.dispatchEvent(evt);
      return evt;
    },
    submitForm(formEl) {
      const evt = new ShimEvent("submit", { bubbles: true, cancelable: true });
      formEl.dispatchEvent(evt);
      return evt;
    },
    async flush(ms = 10) {
      await new Promise((r) => setTimeout(r, ms));
    },
    async mountComponent(Component, props = {}) {
      installGlobals();
      const React = await import("react");
      const { createRoot } = await import("react-dom/client");
      const { act } = React;
      const container = doc.createElement("div");
      body.appendChild(container);
      let root;
      await act(async () => {
        root = createRoot(container);
        root.render(React.createElement(Component, props));
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
      return {
        container,
        act,
        async rerender(nextProps = props) {
          await act(async () => {
            root.render(React.createElement(Component, nextProps));
          });
        },
        async runAct(fn) {
          await act(async () => {
            await fn();
          });
        },
        async unmount() {
          await act(async () => {
            root.unmount();
          });
          if (container.parentNode) {
            container.parentNode.removeChild(container);
          }
        },
      };
    },
  };
}

export function makeDefaultRuntimeStatus(overrides = {}) {
  return {
    hasApiKey: true,
    defaultModel: "gemini-4-hydrogen",
    clipboardBin: "wl-paste",
    timeoutSecs: 30,
    runInBackground: true,
    islandStyle: "island",
    themeMode: "dark",
    accentColor: "violet",
    fontFamily: "sans",
    fontSize: "md",
    mascotStyle: "bot",
    glassOpacity: 90,
    showAura: true,
    collapseOnBlur: true,
    defaultWebSearch: false,
    customSystemPrompt: "",
    availableModels: [
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
    ],
    ...overrides,
  };
}

export function createTauriMock(initialStatusOverrides = {}) {
  let currentStatus = makeDefaultRuntimeStatus(initialStatusOverrides);
  const invokeCalls = [];
  const eventListeners = new Map();
  const dragDropListeners = new Set();
  const unlistenCalls = [];
  const customHandlers = new Map();
  let memoryFacts = [];
  let history = { messages: [], rollingSummary: null };

  const bridge = {
    async invoke(cmd, args) {
      invokeCalls.push({ cmd, args });
      if (customHandlers.has(cmd)) {
        return await customHandlers.get(cmd)(args, currentStatus);
      }
      switch (cmd) {
        case "get_runtime_status":
          return structuredClone(currentStatus);
        case "get_memory_facts":
          return structuredClone(memoryFacts);
        case "get_conversation_history":
          return structuredClone(history);
        case "clear_conversation_history":
          history = { messages: [], rollingSummary: null };
          return null;
        case "save_memory_fact": {
          const fact = {
            id: memoryFacts.length + 1,
            fact: args.fact,
            createdAt: new Date().toISOString(),
          };
          memoryFacts.push(fact);
          return fact;
        }
        case "delete_memory_fact":
          memoryFacts = memoryFacts.filter((f) => f.id !== args.id);
          return null;
        case "set_island_mode":
          return null;
        case "open_settings_window":
        case "minimize_settings_window":
        case "close_settings_window":
        case "quit_app":
          return null;
        case "preview_clipboard":
          return null;
        case "update_settings": {
          const p = args.payload ?? {};
          currentStatus = {
            ...currentStatus,
            runInBackground: p.runInBackground ?? currentStatus.runInBackground,
            defaultModel: p.defaultModel ?? currentStatus.defaultModel,
            timeoutSecs: p.timeoutSecs ?? currentStatus.timeoutSecs,
            clipboardBin: p.clipboardBin ?? currentStatus.clipboardBin,
            islandStyle: p.islandStyle ?? currentStatus.islandStyle,
            themeMode: p.themeMode ?? currentStatus.themeMode,
            accentColor: p.accentColor ?? currentStatus.accentColor,
            fontFamily: p.fontFamily ?? currentStatus.fontFamily,
            fontSize: p.fontSize ?? currentStatus.fontSize,
            mascotStyle: p.mascotStyle ?? currentStatus.mascotStyle,
            glassOpacity: Math.min(
              100,
              Math.max(70, p.glassOpacity ?? currentStatus.glassOpacity),
            ),
            showAura: p.showAura ?? currentStatus.showAura,
            collapseOnBlur: p.collapseOnBlur ?? currentStatus.collapseOnBlur,
            defaultWebSearch:
              p.defaultWebSearch ?? currentStatus.defaultWebSearch,
            customSystemPrompt: (p.customSystemPrompt ?? "").trim(),
            hasApiKey: p.clearApiKey
              ? false
              : p.apiKey
                ? true
                : currentStatus.hasApiKey,
          };
          const snapshot = structuredClone(currentStatus);
          await bridge.emit("zenith://settings-updated", snapshot);
          return snapshot;
        }
        default:
          throw {
            code: "UNKNOWN_ERROR",
            message: `Unmocked Tauri command: ${cmd}`,
          };
      }
    },

    async listen(eventName, handler) {
      if (!eventListeners.has(eventName)) {
        eventListeners.set(eventName, new Set());
      }
      eventListeners.get(eventName).add(handler);
      return () => {
        unlistenCalls.push(eventName);
        eventListeners.get(eventName)?.delete(handler);
      };
    },

    async emit(eventName, payload) {
      const listeners = eventListeners.get(eventName);
      if (!listeners) return;
      for (const fn of [...listeners]) {
        fn({ event: eventName, payload });
      }
    },

    getCurrentWebview() {
      return {
        async onDragDropEvent(handler) {
          dragDropListeners.add(handler);
          return () => {
            unlistenCalls.push("drag-drop");
            dragDropListeners.delete(handler);
          };
        },
      };
    },

    getCurrentWindow() {
      return { label: "main" };
    },
  };

  return {
    bridge,
    install() {
      globalThis.__ZENITH_TEST_TAURI__ = bridge;
    },
    setHandler(cmd, fn) {
      customHandlers.set(cmd, fn);
    },
    setStatus(next) {
      currentStatus = makeDefaultRuntimeStatus(next);
    },
    getStatus() {
      return structuredClone(currentStatus);
    },
    getInvokeCalls() {
      return [...invokeCalls];
    },
    clearInvokeCalls() {
      invokeCalls.length = 0;
    },
    getUnlistenCalls() {
      return [...unlistenCalls];
    },
    getListenerCount(eventName) {
      return eventListeners.get(eventName)?.size ?? 0;
    },
    getDragDropListenerCount() {
      return dragDropListeners.size;
    },
    async emitEvent(eventName, payload) {
      await bridge.emit(eventName, payload);
    },
    async emitDragDrop(payload) {
      for (const fn of [...dragDropListeners]) {
        fn({ payload });
      }
    },
  };
}
