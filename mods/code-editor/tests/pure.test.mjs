// Self-check for pure.js. Run from the mod folder:
//   node tests/pure.test.mjs
import { fuzzyScore, isMarkdown, langFor, lineOffset, toNative, toPosix } from "../pure.js";

let count = 0;

function ok(condition, label) {
  count += 1;
  if (!condition) {
    console.error(`FAIL ${count}: ${label}`);
    process.exit(1);
  }
}

function eq(actual, expected, label) {
  count += 1;
  if (actual !== expected) {
    console.error(`FAIL ${count}: ${label}`);
    console.error(`  expected: ${JSON.stringify(expected)}`);
    console.error(`  actual:   ${JSON.stringify(actual)}`);
    process.exit(1);
  }
}

// langFor: known extensions map, unknown ones pass through, none is txt.
eq(langFor("src/a.ts"), "js", "langFor maps ts to js");
eq(langFor("src/App.tsx"), "js", "langFor maps tsx to js");
eq(langFor("a.toml"), "yaml", "langFor maps toml to yaml");
eq(langFor("a.jsonc"), "json", "langFor maps jsonc to json");
eq(langFor("App.vue"), "html", "langFor maps vue to html");
eq(langFor("README.md"), "md", "langFor keeps md");
eq(langFor("src/main.py"), "py", "langFor keeps py");
eq(langFor("Makefile"), "txt", "langFor has no extension -> txt");
eq(langFor(".gitignore"), "txt", "langFor dotfile without extension -> txt");

// lineOffset: 1-based line starts, clamped at both ends.
eq(lineOffset("a\nb\nc", 1), 0, "lineOffset line 1 is offset 0");
eq(lineOffset("a\nb\nc", 2), 2, "lineOffset line 2 starts after first newline");
eq(lineOffset("a\nb\nc", 3), 4, "lineOffset line 3 starts after second newline");
eq(lineOffset("a\nb\nc", 0), 0, "lineOffset line 0 clamps to start");
eq(lineOffset("a\nb\nc", 99), 5, "lineOffset past the end clamps to end");
eq(lineOffset("", 5), 0, "lineOffset empty text stays 0");

// toPosix / toNative: separators change, drive letters stay.
eq(toPosix("C:\\Users\\test\\a.ts"), "C:/Users/test/a.ts", "toPosix turns backslashes into slashes");
eq(toPosix("src\\nested\\b.ts"), "src/nested/b.ts", "toPosix relative path");
eq(toNative("C:/Users/test/a.ts"), "C:\\Users\\test\\a.ts", "toNative restores Windows separators");
eq(toNative("//server/share/a.ts"), "\\\\server\\share\\a.ts", "toNative UNC path");
eq(toNative("/home/yue/a.ts"), "/home/yue/a.ts", "toNative leaves POSIX paths alone");

// fuzzyScore: case-insensitive subsequence, ranking and tie-break.
ok(fuzzyScore("patyml", "cords.patch.yml") > 0, "fuzzyScore patyml matches cords.patch.yml");
eq(fuzzyScore("PATYML", "cords.patch.yml"), fuzzyScore("patyml", "cords.patch.yml"),
  "fuzzyScore is case-insensitive");
eq(fuzzyScore("zzz", "cords.patch.yml"), 0, "fuzzyScore returns 0 when there is no subsequence");
ok(fuzzyScore("main", "src/main.ts") > fuzzyScore("main", "main/a.ts"),
  "fuzzyScore ranks a file-name hit above a folder-name hit");
ok(fuzzyScore("main", "src/main.ts") > fuzzyScore("main", "src/m_a_i_n.ts"),
  "fuzzyScore ranks consecutive hits above scattered ones");
ok(fuzzyScore("ab", "a/b") > fuzzyScore("ab", "aa/b"),
  "fuzzyScore breaks ties by shorter path");
ok(fuzzyScore("patyml", "cords.patch.yml") > fuzzyScore("p", "cords.patch.yml"),
  "fuzzyScore rewards matching more query characters");

// isMarkdown: the extensions that wrap and can preview.
ok(isMarkdown("README.md"), "isMarkdown md");
ok(isMarkdown("docs/guide.MARKDOWN"), "isMarkdown case-insensitive .markdown");
ok(isMarkdown("src/page.mdx"), "isMarkdown mdx");
ok(!isMarkdown("src/main.ts"), "isMarkdown rejects ts");
ok(!isMarkdown("notes.md.txt"), "isMarkdown needs the extension at the end");
ok(!isMarkdown("md"), "isMarkdown needs a dot");

// mdpreview: preview text fallback and mode normalization.
import { normalizeMode, previewTextOf } from "../mdpreview.js";

eq(previewTextOf(undefined), "", "previewTextOf undefined -> empty");
eq(previewTextOf(null), "", "previewTextOf null -> empty");
eq(previewTextOf(42), "", "previewTextOf non-string -> empty");
eq(previewTextOf(""), "", "previewTextOf keeps an empty string");
eq(previewTextOf("# Hi\n\nbody"), "# Hi\n\nbody", "previewTextOf keeps markdown text");
eq(normalizeMode("preview", true), "preview", "normalizeMode preview for markdown");
eq(normalizeMode("preview", false), "source", "normalizeMode preview needs markdown");
eq(normalizeMode("source", true), "source", "normalizeMode source stays source");
eq(normalizeMode(undefined, true), "source", "normalizeMode unknown mode -> source");
eq(normalizeMode("PREVIEW", true), "source", "normalizeMode is exact");

console.log(`ALL PASS ${count}`);
