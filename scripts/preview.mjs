import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const types = {"index.html":"text/html","app.js":"text/javascript","app.css":"text/css",
  "draws.json":"application/json","favicon.svg":"image/svg+xml","THIRD_PARTY_NOTICES.txt":"text/plain"};
const prefix = "/shuangcai-overlay/";
const port = Number(process.env.PORT || 4187);
createServer(async (request, response) => {
  const path = request.url.split("?")[0];
  if (path === "/" || path === prefix.slice(0,-1)) {
    response.writeHead(302, {location:prefix}).end();
    return;
  }
  const name = path.slice(prefix.length) || "index.html";
  if (!path.startsWith(prefix) || !Object.hasOwn(types,name)) { response.writeHead(404).end(); return; }
  try {
    const data = await readFile(new URL("../dist/"+name, import.meta.url));
    response.writeHead(200,{"Content-Type":types[name]+"; charset=utf-8","Cache-Control":"no-store"}).end(data);
  } catch { response.writeHead(404).end("Run npm run build first."); }
}).listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:"+port+prefix));
