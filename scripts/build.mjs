import { build } from "esbuild";
import { readFile, mkdir, writeFile, copyFile } from "node:fs/promises";
import { validateArchive } from "../lib/archive.mjs";

const snapshot = await readFile("public/draws.json","utf8");
validateArchive(JSON.parse(snapshot));
const result = await build({
  entryPoints: ["src/index.tsx"], bundle: true, minify: true, jsx: "automatic",
  target: "es2022", platform: "browser", outfile: "dist/app.js", write: false,
  define: { "process.env.NODE_ENV": '"production"' }, legalComments: "inline",
});
const [js, css] = ["js","css"].map(ext => result.outputFiles.find(file => file.path.endsWith("."+ext)).text);
const favicon = await readFile("public/favicon.svg","utf8");
const notices = (await Promise.all(["react","react-dom","scheduler"].map(async pkg =>
  pkg + "\n" + await readFile("node_modules/"+pkg+"/LICENSE","utf8")))).join("\n\n");

function html(inline) {
  const icon = inline ? "data:image/svg+xml,"+encodeURIComponent(favicon) : "./favicon.svg";
  const style = inline ? "<style>"+css+"</style>" : '<link rel="stylesheet" href="./app.css">';
  const script = inline
    ? '<script type="application/json" id="snapshot">'+snapshot.replaceAll("<","\\u003c")+'</script><script>'+js.replace(/<\/script/gi,"<\\/script")+"</script>"
    : '<script src="./app.js" defer></script>';
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="按完整期号对齐双色球和大乐透，查看重叠、遗漏和连号，在浏览器本地保存观察方案。">
<meta name="theme-color" content="#12685d">
<title>双彩重叠走势图${inline ? " · 离线版" : ""}</title>
<link rel="icon" href="${icon}">
${style}</head>
<body><div id="root"><noscript>请启用 JavaScript 查看双彩重叠走势图。</noscript></div>
${script}
${inline ? "<!--\n"+notices+"\n-->" : ""}
</body></html>\n`;
}
await Promise.all(["dist","offline"].map(p=>mkdir(p,{recursive:true})));
await Promise.all([
  writeFile("dist/index.html",html(false)), writeFile("dist/app.js",js), writeFile("dist/app.css",css),
  writeFile("dist/THIRD_PARTY_NOTICES.txt",notices), writeFile("dist/.nojekyll",""),
  copyFile("public/draws.json","dist/draws.json"), copyFile("public/favicon.svg","dist/favicon.svg"),
  writeFile("offline/shuangcai-overlay.html",html(true))
]);
await mkdir("docs", { recursive: true });
const entries = [".nojekyll", "index.html", "app.js", "app.css", "favicon.svg", "draws.json", "THIRD_PARTY_NOTICES.txt"];
await Promise.all(entries.map(name => copyFile("dist/" + name, "docs/" + name)));
console.log("已生成 docs/、dist/ 和 offline/shuangcai-overlay.html");
