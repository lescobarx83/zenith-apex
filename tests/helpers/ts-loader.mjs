import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WORKSPACE_ROOT = path.resolve(__dirname, "../..");
const SRC_ROOT = path.join(WORKSPACE_ROOT, "src");

const TAURI_MOCK_MODULES = new Set([
  "@tauri-apps/api/core",
  "@tauri-apps/api/event",
  "@tauri-apps/api/webview",
  "@tauri-apps/api/window",
]);

function resolveTsFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.mjs`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
    path.join(basePath, "index.js"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

let registered = false;

export function registerTsLoader() {
  if (registered) return;
  registered = true;

  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (TAURI_MOCK_MODULES.has(specifier)) {
        return {
          shortCircuit: true,
          url: `tauri-mock:///${specifier}`,
        };
      }

      if (specifier.endsWith(".css")) {
        const parentDir = context.parentURL
          ? path.dirname(fileURLToPath(context.parentURL))
          : WORKSPACE_ROOT;
        const resolvedCss = path.resolve(parentDir, specifier);
        return {
          shortCircuit: true,
          url: `css-stub:///${resolvedCss}`,
        };
      }

      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        context.parentURL &&
        context.parentURL.startsWith("file:")
      ) {
        const parentPath = fileURLToPath(context.parentURL);
        if (
          parentPath.startsWith(SRC_ROOT) ||
          parentPath.startsWith(path.join(WORKSPACE_ROOT, "tests"))
        ) {
          const target = path.resolve(path.dirname(parentPath), specifier);
          const resolved = resolveTsFile(target);
          if (resolved) {
            return {
              shortCircuit: true,
              url: pathToFileURL(resolved).href,
            };
          }
        }
      }

      return nextResolve(specifier, context);
    },

    load(url, context, nextLoad) {
      if (url.startsWith("css-stub:///")) {
        return {
          shortCircuit: true,
          format: "module",
          source: "export default {};",
        };
      }

      if (url.startsWith("tauri-mock:///")) {
        const modName = url.slice("tauri-mock:///".length);
        if (modName === "@tauri-apps/api/core") {
          return {
            shortCircuit: true,
            format: "module",
            source: `
              export async function invoke(cmd, args) {
                const bridge = globalThis.__ZENITH_TEST_TAURI__;
                if (!bridge || typeof bridge.invoke !== "function") {
                  throw new Error("Tauri mock bridge not initialized for invoke(" + cmd + ")");
                }
                return await bridge.invoke(cmd, args);
              }
            `,
          };
        }
        if (modName === "@tauri-apps/api/event") {
          return {
            shortCircuit: true,
            format: "module",
            source: `
              export async function listen(eventName, handler) {
                const bridge = globalThis.__ZENITH_TEST_TAURI__;
                if (!bridge || typeof bridge.listen !== "function") {
                  return () => {};
                }
                return await bridge.listen(eventName, handler);
              }
              export async function emit(eventName, payload) {
                const bridge = globalThis.__ZENITH_TEST_TAURI__;
                if (bridge && typeof bridge.emit === "function") {
                  return await bridge.emit(eventName, payload);
                }
              }
            `,
          };
        }
        if (modName === "@tauri-apps/api/webview") {
          return {
            shortCircuit: true,
            format: "module",
            source: `
              export function getCurrentWebview() {
                const bridge = globalThis.__ZENITH_TEST_TAURI__;
                if (bridge && typeof bridge.getCurrentWebview === "function") {
                  return bridge.getCurrentWebview();
                }
                return {
                  onDragDropEvent: async () => () => {},
                };
              }
            `,
          };
        }
        if (modName === "@tauri-apps/api/window") {
          return {
            shortCircuit: true,
            format: "module",
            source: `
              export function getCurrentWindow() {
                const bridge = globalThis.__ZENITH_TEST_TAURI__;
                if (bridge && typeof bridge.getCurrentWindow === "function") {
                  return bridge.getCurrentWindow();
                }
                return { label: "main" };
              }
            `,
          };
        }
      }

      if (url.endsWith(".ts") || url.endsWith(".tsx")) {
        const filePath = fileURLToPath(url);
        const sourceText = fs.readFileSync(filePath, "utf8");
        const result = ts.transpileModule(sourceText, {
          fileName: filePath,
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
            esModuleInterop: true,
            allowImportingTsExtensions: true,
            sourceMap: false,
          },
        });
        return {
          shortCircuit: true,
          format: "module",
          source: result.outputText,
        };
      }

      return nextLoad(url, context);
    },
  });
}
