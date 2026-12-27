import { build, type Metafile } from "esbuild";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const CAPNWEB_PACKAGE = /\/node_modules\/capnweb\//;

/**
 * Package files of capnweb in the entry's initial load (the entry output
 * and everything it statically imports) and in the outputs loaded later.
 */
async function capnwebInputs(
  entryPoint: string
): Promise<{ initial: string[]; deferred: string[] }> {
  const { metafile } = await build({
    entryPoints: [resolve(entryPoint)],
    bundle: true,
    format: "esm",
    metafile: true,
    outdir: "dist",
    platform: "browser",
    splitting: true,
    target: "es2021",
    write: false
  });

  const outputs = Object.entries(metafile.outputs);
  const entry = outputs.find(([, output]) => output.entryPoint === entryPoint);
  if (!entry) throw new Error(`No output for ${entryPoint}`);

  // A Set visits members added while it is being iterated.
  const initial = new Set([entry[0]]);
  for (const path of initial) {
    for (const imported of metafile.outputs[path].imports) {
      if (imported.kind === "import-statement" && !imported.external) {
        initial.add(imported.path);
      }
    }
  }

  const capnwebFiles = (selected: [string, Metafile["outputs"][string]][]) =>
    selected.flatMap(([, output]) =>
      Object.keys(output.inputs).filter((input) => CAPNWEB_PACKAGE.test(input))
    );
  return {
    initial: capnwebFiles(outputs.filter(([path]) => initial.has(path))),
    deferred: capnwebFiles(outputs.filter(([path]) => !initial.has(path)))
  };
}

describe("client bundle isolation from capnweb (#3599)", () => {
  it.each(["src/client.ts", "src/react.tsx"])(
    "loads capnweb outside the initial bundle of %s",
    async (entryPoint) => {
      const { initial, deferred } = await capnwebInputs(entryPoint);
      expect(initial).toEqual([]);
      expect(deferred).not.toEqual([]);
    }
  );
});
